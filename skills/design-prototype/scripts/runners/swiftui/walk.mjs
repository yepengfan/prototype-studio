// Runs a prototype's walk, on the iPhone simulator or on the Mac itself, and turns
// what it recorded into the clickable screenshots of the collection.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { savedSeen } from "../../lib/components.mjs";
import { UserError, prototypeDir, toPosix, viewsOf, writeJson } from "../../lib/workspace.mjs";
import { withBuild } from "./build.mjs";
import { contentOf } from "./checker.mjs";
import * as iphone from "./iphone-walk.mjs";
import * as mac from "./mac-walk.mjs";
import { ownComponents } from "./new-components.mjs";
import { keepForOpening } from "./open.mjs";
import { isMac } from "./platforms.mjs";
import { codeOnly, lineAt, swiftFiles } from "./source.mjs";
import { requireXcode } from "./tools.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../index.mjs").Finding} Finding
 * @typedef {{ kind: "tap" | "type" | "clear" | "swipe" | "scroll" | "rightClick" | "doubleClick" | "closeMenu" | "shortcut" | "command" | "drag" | "drop" | "same" | "other", label: string, frame?: [number, number, number, number], end?: [number, number], goal?: string }} Action  `end` and `goal`: where a drag was let go, as a point and in words.
 * @typedef {{ shot: string, page: string, state?: string, named?: boolean, starts?: boolean, key: string, action?: Action, size?: [number, number], shows?: string[] }} Step  `size`: of the samples of a new component, which are as high as they need. `shows`: the new components on that screen.
 * @typedef {{ size: [number, number], brightness: number, screens: Step[] }} Recording
 * @typedef {{ image: string, page: string, state?: string, keys: string[], actions: (Action & { to: number })[], size?: [number, number] }} Screen
 * @typedef {{ build: import("./build.mjs").Build, info: Prototype, folder: string, dir: string, fixed: boolean }} Task  `fixed`: the pages force one colour scheme.
 * @typedef {{ recordings: Map<string, Recording>, errors: Finding[], warnings: Finding[], absent: { kind: string, name: string }[] }} Recorded  `absent`: icons, colours and images that do not exist.
 * @typedef {(task: Task, sets: string[]) => Promise<Recorded>} Recorder
 */

/** @returns {Promise<import("../index.mjs").Findings & { screens: string[] }>} */
export async function walk(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, { quick = false } = {}) {
  requireXcode(info.platform);
  const recorder = isMac(info.platform) ? mac : iphone;
  const sets = quick ? recorder.quickSets : recorder.setsOf(info);
  // Shots go to the cache first; a failed walk must not replace good screenshots.
  const cache = path.join(ws.cache, info.id);
  const folder = path.join(cache, "walk");
  const dir = prototypeDir(ws, info.id);
  const content = await contentOf(ws, info);
  const fixed = content.app.some((file) => file.endsWith(".swift") && fs.statSync(file).isFile() && /\.preferredColorScheme\(\s*\.(dark|light)/.test(codeOnly(fs.readFileSync(file, "utf8"))) && !file.includes("PrototypeApp"));

  const own = ownComponents(ws, info);

  return withBuild(ws, "prototype", info.id, content, async (build) => {
    if (build.code !== 0) throw new UserError("The prototype changed while it was checked, and does not build now. Run check again.");
    const { recordings, errors, warnings, absent } = await recorder.record({ build, info, folder, dir, fixed }, sets);
    const seen = seenIn(recordings, own);
    if (!errors.length) {
      for (const { name } of own) if (!seen[name]) errors.push({ rule: "new-component", message: `"${name}" is declared as a new component, but no page or state in the pictures shows it.` });
      if (stuck(recordings)) (fixed ? warnings : errors).push({ rule: "appearance", message: fixed ? "The pages force one colour scheme, so light and dark look the same." : `Dark mode looks as bright as light mode${isMac(info.platform) ? "" : ", also after restarting the simulator"}. The first page probably uses fixed colours such as Color.white; use system colours.` });
      const reached = unreached(info, recordings);
      errors.push(...reached.errors);
      warnings.push(...reached.warnings);
    }
    for (const { kind, name } of absent) errors.push({ ...whereIs(content.app, dir, name), rule: `unknown-${kind}`, message: `There is no ${kind === "symbol" ? "SF Symbol" : kind} "${name}"; the app shows an empty space.` });
    if (errors.length) return { errors, warnings, screens: [] };

    const final = quick ? path.join(cache, "quick") : path.join(dir, "screens");
    const fresh = path.join(cache, "screens");
    fs.rmSync(fresh, { recursive: true, force: true });
    /** @type {Record<string, any>} */
    const saved = {};
    for (const set of sets) saved[set] = publish(/** @type {Recording} */ (recordings.get(set)), path.join(folder, set), path.join(fresh, set));
    const source = fingerprint(content);
    writeJson(path.join(fresh, "walk.json"), { sets: saved, source });
    if (info.components?.length) writeJson(path.join(fresh, savedSeen), seen);
    fs.rmSync(final, { recursive: true, force: true });
    fs.cpSync(fresh, final, { recursive: true });
    if (!quick) keepForOpening(ws, info, build, source);

    const readable = isMac(info.platform) ? mac.readable(recordings, folder, path.join(cache, "png")) : final;
    return { errors, warnings, screens: sets.flatMap((set) => fs.readdirSync(path.join(readable, set)).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(readable, set, f))) };
  });
}

/**
 * Changes with everything the project puts into the app: the prototype, the setup file, the
 * packages. Not with the folder it lies in, so it is the same on another Mac.
 */
export function fingerprint(/** @type {Awaited<ReturnType<typeof contentOf>>} */ content) {
  const hash = createHash("sha256");
  for (const file of [...content.own, ...content.packages.flatMap((p) => [p.path, ...p.inner].flatMap(swiftFiles))]) hash.update(path.basename(file)).update("\0").update(fs.readFileSync(file)).update("\0");
  return hash.digest("hex").slice(0, 16);
}

/** The first light and the first dark set look equally bright. */
function stuck(/** @type {Map<string, Recording>} */ recordings) {
  const first = (/** @type {string} */ look) => [...recordings].find(([set]) => set.startsWith(look))?.[1];
  const [light, dark] = [first("light"), first("dark")];
  return Boolean(light && dark && light.brightness - dark.brightness < 0.1);
}

const named = (/** @type {Recording | undefined} */ recording) => (recording?.screens ?? []).filter((s, i, all) => s.named && all.findIndex((o) => o.named && o.page === s.page && o.state === s.state) === i);

/** A step that scrolls to look for something ends on another screen than it began on, so then there are two. */
export function failurePictures(/** @type {string | undefined} */ end, /** @type {string | undefined} */ before) {
  if (!end) return "";
  return before ? `\n    Screenshot as the step began, before the walk scrolled: ${toPosix(before)}\n    Screenshot when it gave up, after scrolling: ${toPosix(end)}` : `\n    Screenshot: ${toPosix(end)}`;
}

/** The first part of a set's name: "light", "dark" or, for an iPhone, "large" for larger text. */
const lookOf = (/** @type {string} */ set) => set.split("-")[0];

/**
 * On which pages and states each new component shows. Pages mark it where they use it; one that is
 * only a part of another new component shows where that does. Exported for the tests.
 * @param {Map<string, Recording>} recordings
 * @param {{ name: string, files: string[] }[]} own
 */
export function seenIn(recordings, own) {
  /** @type {Record<string, string[]>} */
  const seen = Object.fromEntries(own.map(({ name }) => [name, []]));
  for (const [, recording] of recordings)
    for (const { page, state, shows = [] } of named(recording))
      for (const name of shows) if (seen[name]) seen[name] = [...new Set([...seen[name], state ? `${page}--${state}` : page])];
  const code = new Map(own.map(({ name, files }) => [name, files.map((file) => codeOnly(fs.readFileSync(file, "utf8"))).join("\n")]));
  // Each round reaches one level deeper.
  for (const _ of own)
    for (const { name } of own)
      for (const outer of own) if (outer.name !== name && new RegExp(`\\b${name}\\b`).test(code.get(outer.name) ?? "")) seen[name] = [...new Set([...seen[name], ...seen[outer.name]])];
  return Object.fromEntries(Object.entries(seen).filter(([, views]) => views.length));
}

/** What the walk left out, or recorded without need. Exported for the tests. */
export function unreached(/** @type {Prototype} */ info, /** @type {Map<string, Recording>} */ recordings) {
  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];
  const lightOnly = new Set(info.pages.flatMap((page) => (page.states ?? []).filter((state) => state.lightOnly).map((state) => `${page.id}/${state.id}`)));
  const again = new Set([...recordings].filter(([set]) => lookOf(set) !== "light").flatMap(([, recording]) => named(recording).map((s) => `${s.page}/${s.state ?? ""}`)).filter((key) => lightOnly.has(key)));
  if (again.size) warnings.push({ rule: "walk", message: `Marked "lightOnly", but Walk.swift takes it in the other looks too, which costs the time it should save: ${[...again].join(", ")}. Put that path into: if walk.look == "light" { ... }` });
  for (const [set, recording] of recordings) {
    const seen = new Set(named(recording).map((s) => `${s.page}/${s.state ?? ""}`));
    const listed = new Set(viewsOf(info).flatMap((page) => [`${page.id}/`, ...(page.states ?? []).map((state) => `${page.id}/${state.id}`)]));
    for (const key of listed) {
      if (seen.has(key) || (lightOnly.has(key) && lookOf(set) !== "light")) continue;
      const [page, state] = key.split("/");
      errors.push({ rule: "walk", message: state ? `[${set}] Walk.swift never recorded state "${state}" of page "${page}": walk.state("${page}", "${state}")` : `[${set}] Walk.swift never recorded page "${page}": walk.page("${page}")` });
    }
    for (const key of seen) {
      const [page, state] = key.split("/");
      if (!listed.has(key)) errors.push({ rule: "walk", message: `[${set}] Walk.swift records ${state ? `state "${state}" of ` : ""}page "${page}", but prototype.json does not list it` });
    }
    // Mostly the same list for every set; once is enough.
    if (errors.length) break;
  }
  return { errors, warnings };
}

/**
 * Copy the pictures and link the screens. Moments that look the same share a
 * picture and become one screen, so it can be left by every control the walk used there.
 * Exported for the tests.
 */
export function publish(/** @type {Recording} */ recording, /** @type {string} */ from, /** @type {string} */ to) {
  /** @type {Screen[]} */
  const screens = [];
  const canonical = new Set(named(recording));
  const steps = recording.screens.map((step, i) => {
    const picture = fs.readFileSync(path.join(from, step.shot));
    return { step, i, picture, look: `${step.page}/${picture.toString("base64")}`, name: canonical.has(step) ? (step.state ? `${step.page}--${step.state}` : step.page) : undefined };
  });
  /** @type {Map<string, string>} */
  const images = new Map();
  for (const { look, name } of steps) if (name && !images.has(look)) images.set(look, name);
  const index = steps.map(({ step, i, picture, look, name }) => {
    const image = name ?? images.get(look) ?? `steps/${String(i).padStart(3, "0")}`;
    if (!images.has(look)) images.set(look, image);
    let at = screens.findIndex((s) => s.image === image);
    if (at < 0) {
      const file = path.join(to, `${image}${path.extname(step.shot)}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, picture);
      at = screens.push({ image, page: step.page, ...(step.state ? { state: step.state } : {}), ...(step.size ? { size: step.size } : {}), keys: [], actions: [] }) - 1;
    }
    screens[at].keys.push(step.key);
    return at;
  });
  recording.screens.forEach((step, i) => {
    // The last screen of a walk, and the last one before a restart, lead nowhere.
    if (!step.action || i + 1 >= index.length) return;
    const { actions } = screens[index[i]];
    const same = actions.some((a) => a.kind === step.action?.kind && a.label === step.action?.label && String(a.frame) === String(step.action?.frame) && String(a.end) === String(step.action?.end));
    if (!same) actions.push({ ...step.action, to: index[i + 1] });
  });
  return { size: recording.size, screens };
}

/** Where a name from the log is written in the sources, if it is there literally. */
function whereIs(/** @type {string[]} */ files, /** @type {string} */ dir, /** @type {string} */ text) {
  for (const file of files) {
    if (!file.endsWith(".swift")) continue;
    const source = fs.readFileSync(file, "utf8");
    const at = source.indexOf(`"${text}"`);
    if (at >= 0) return { file: toPosix(path.relative(dir, file)), line: lineAt(source, at) };
  }
  return {};
}

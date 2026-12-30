// Runs a prototype's walk in the simulator and turns what it recorded into the
// clickable screenshots of the collection.
import fs from "node:fs";
import path from "node:path";
import { UserError, prototypeDir, toPosix, writeJson } from "../../lib/workspace.mjs";
import { withBuild } from "./build.mjs";
import { contentOf } from "./checker.mjs";
import { withSimulator } from "./simulator.mjs";
import { codeOnly, lineAt } from "./source.mjs";
import { requireXcode, run } from "./tools.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../index.mjs").Finding} Finding
 * @typedef {{ kind: "tap" | "type" | "clear" | "swipe" | "other", label: string, frame?: [number, number, number, number] }} Action
 * @typedef {{ shot: string, page: string, state?: string, named?: boolean, starts?: boolean, key: string, action?: Action }} Step
 * @typedef {{ size: [number, number], brightness: number, ignored?: string[], screens: Step[], error?: { message: string, file: string, line: number, crashed?: boolean } }} Recording
 * @typedef {{ image: string, page: string, state?: string, keys: string[], actions: (Action & { to: number })[] }} Screen
 */

const SETS = { light: "test1Light", dark: "test2Dark", large: "test3Large" };
/** @typedef {keyof typeof SETS} SetName */
export const quickNote = "light mode only";

/** @returns {Promise<import("../index.mjs").Findings & { screens: string[] }>} */
export async function walk(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, { quick = false } = {}) {
  requireXcode();
  const sets = /** @type {SetName[]} */ (quick ? ["light"] : Object.keys(SETS));
  // Shots go to the cache first; a failed walk must not replace good screenshots.
  const cache = path.join(ws.cache, info.id);
  const folder = path.join(cache, "walk");
  const content = await contentOf(ws, info);
  const fixed = content.app.some((file) => file.endsWith(".swift") && fs.statSync(file).isFile() && /\.preferredColorScheme\(\s*\.(dark|light)/.test(codeOnly(fs.readFileSync(file, "utf8"))) && !file.includes("PrototypeApp"));

  const { recordings, log, crashed } = await withBuild(ws, "prototype", info.id, content, async (build) => {
    if (build.code !== 0) throw new UserError("The prototype changed while it was checked, and does not build now. Run check again.");
    return withSimulator(async ({ udid, restart }) => {
      const record = async (/** @type {SetName[]} */ wanted) => {
        for (const set of wanted) fs.rmSync(path.join(folder, set), { recursive: true, force: true });
        fs.mkdirSync(folder, { recursive: true });
        const results = path.join(cache, "result.xcresult");
        fs.rmSync(results, { recursive: true, force: true });
        const { code, out } = await run(
          "xcodebuild",
          ["test-without-building", "-destination", `id=${udid}`, "-resultBundlePath", results, "-collect-test-diagnostics", "never", ...wanted.map((set) => `-only-testing:Walk/PrototypeWalk/${SETS[set]}`), ...build.args],
          { env: { TEST_RUNNER_WALK_FOLDER: folder, TEST_RUNNER_WALK_LOCALE: info.locale ?? "en_US" }, timeout: 900_000 },
        );
        fs.rmSync(results, { recursive: true, force: true });
        return { code, out, recordings: new Map(wanted.flatMap((set) => read(folder, set))) };
      };
      const started = Date.now();
      const result = await record(sets);
      // A busy Mac can stop the test runner, which leaves no recording, or crash the app inside
      // Apple's own code. A mistake in the prototype comes back every time, so try once more.
      const unfinished = sets.filter((set) => !result.recordings.has(set) || result.recordings.get(set)?.error?.crashed);
      const wrong = (/** @type {Map<SetName, Recording>} */ recordings) => [...recordings.values()].some((r) => r.error && !r.error.crashed);
      let crashed = false;
      if (unfinished.length && !wrong(result.recordings)) {
        crashed = [...result.recordings.values()].some((r) => r.error);
        console.error(`The ${crashed ? "app" : "simulator"} stopped during the walk (${unfinished.join(", ")}). Restarting the simulator and trying again ...${crashed ? "" : `\n${reason(result.out)}`}`);
        await restart();
        const again = await record(unfinished);
        for (const [set, recording] of again.recordings) result.recordings.set(set, recording);
        if (unfinished.some((set) => !again.recordings.has(set)) && ![...again.recordings.values()].some((r) => r.error)) throw new UserError(`The walk stopped twice in the simulator:\n${reason(again.out)}`);
      }
      // The simulator once accepted dark mode and stayed light, so look at the picture itself.
      if (!fixed && stuck(result.recordings)) {
        console.error("Dark mode did not take effect. Restarting the simulator and trying again ...");
        await restart();
        const again = await record(["light", "dark"]);
        for (const [set, recording] of again.recordings) result.recordings.set(set, recording);
      }
      const log = await appLog(udid, started);
      return { recordings: result.recordings, log, crashed };
    });
  });

  const dir = prototypeDir(ws, info.id);
  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];
  for (const [set, { error }] of recordings) {
    if (!error) continue;
    const crash = error.crashed ? log.crash : "";
    const failed = path.join(folder, set, "_failed.png");
    errors.push({ ...(error.file ? { file: toPosix(path.relative(dir, error.file)), line: error.line } : {}), rule: "walk", message: `[${set}] ${error.message}${crash ? `\n    ${crash}` : ""}\n    Screenshot: ${toPosix(failed)}` });
  }
  const ignored = new Set([...recordings.values()].flatMap((r) => r.ignored ?? []));
  if (crashed && !errors.length) warnings.push({ rule: "walk", message: `The app stopped once and worked the second time. A busy Mac can cause that; if it comes back, look at the page.${log.crash ? ` ${log.crash}` : ""}` });
  for (const name of ignored) warnings.push({ rule: "walk", message: `"${name}" did nothing on the first tap and worked on the second. A busy simulator can lose a tap; if this comes back, look at the page.` });
  if (!errors.length) {
    if (stuck(recordings)) (fixed ? warnings : errors).push({ rule: "appearance", message: fixed ? "The pages force one colour scheme, so light and dark look the same." : "Dark mode looks as bright as light mode, also after restarting the simulator. The first page probably uses fixed colours such as Color.white; use system colours." });
    errors.push(...unreached(info, recordings));
  }
  for (const { kind, name } of log.absent) errors.push({ ...whereIs(content.app, dir, name), rule: `unknown-${kind}`, message: `There is no ${kind === "symbol" ? "SF Symbol" : kind} "${name}"; the app shows an empty space.` });
  if (errors.length) return { errors, warnings, screens: [] };

  const final = quick ? path.join(cache, "quick") : path.join(dir, "screens");
  const fresh = path.join(cache, "screens");
  fs.rmSync(fresh, { recursive: true, force: true });
  /** @type {Record<string, any>} */
  const saved = {};
  for (const set of sets) saved[set] = publish(/** @type {Recording} */ (recordings.get(set)), path.join(folder, set), path.join(fresh, set));
  writeJson(path.join(fresh, "walk.json"), { sets: saved });
  fs.rmSync(final, { recursive: true, force: true });
  fs.cpSync(fresh, final, { recursive: true });
  return { errors, warnings, screens: sets.flatMap((set) => fs.readdirSync(path.join(final, set)).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(final, set, f))) };
}

/** The lines of xcodebuild's output that say why it stopped. */
const reason = (/** @type {string} */ out) => {
  const lines = out.split("\n").filter((line) => !/^objc\[/.test(line) && /error:|crash|unexpected exit|timed out|failed to|\*\* /i.test(line));
  return (lines.length ? [...new Set(lines)].slice(0, 12).map((line) => line.slice(0, 300)).join("\n") : out.trim()).slice(-1500);
};

/** @returns {[SetName, Recording][]} */
function read(/** @type {string} */ folder, /** @type {SetName} */ set) {
  const file = path.join(folder, set, "walk.json");
  return fs.existsSync(file) ? [[set, JSON.parse(fs.readFileSync(file, "utf8"))]] : [];
}

function stuck(/** @type {Map<SetName, Recording>} */ recordings) {
  const [light, dark] = [recordings.get("light"), recordings.get("dark")];
  return Boolean(light && dark && !light.error && !dark.error && light.brightness - dark.brightness < 0.1);
}

const named = (/** @type {Recording | undefined} */ recording) => (recording?.screens ?? []).filter((s, i, all) => s.named && all.findIndex((o) => o.named && o.page === s.page && o.state === s.state) === i);

function unreached(/** @type {Prototype} */ info, /** @type {Map<SetName, Recording>} */ recordings) {
  /** @type {Finding[]} */
  const errors = [];
  for (const [set, recording] of recordings) {
    const seen = new Set(named(recording).map((s) => `${s.page}/${s.state ?? ""}`));
    const listed = new Set(info.pages.flatMap((page) => [`${page.id}/`, ...(page.states ?? []).map((state) => `${page.id}/${state.id}`)]));
    for (const key of listed) {
      if (seen.has(key)) continue;
      const [page, state] = key.split("/");
      errors.push({ rule: "walk", message: state ? `[${set}] Walk.swift never recorded state "${state}" of page "${page}": walk.state("${page}", "${state}")` : `[${set}] Walk.swift never recorded page "${page}": walk.page("${page}")` });
    }
    for (const key of seen) {
      const [page, state] = key.split("/");
      if (!listed.has(key)) errors.push({ rule: "walk", message: `[${set}] Walk.swift records ${state ? `state "${state}" of ` : ""}page "${page}", but prototype.json does not list it` });
    }
    // The same list for every set; once is enough.
    if (errors.length) break;
  }
  return errors;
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
      const file = path.join(to, `${image}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, picture);
      at = screens.push({ image, page: step.page, ...(step.state ? { state: step.state } : {}), keys: [], actions: [] }) - 1;
    }
    screens[at].keys.push(step.key);
    return at;
  });
  recording.screens.forEach((step, i) => {
    // The last screen of a walk, and the last one before a restart, lead nowhere.
    if (!step.action || i + 1 >= index.length) return;
    const { actions } = screens[index[i]];
    const same = actions.some((a) => a.kind === step.action?.kind && a.label === step.action?.label && String(a.frame) === String(step.action?.frame));
    if (!same) actions.push({ ...step.action, to: index[i + 1] });
  });
  return { size: recording.size, screens };
}

/** Icons, colours and images the app asked for in vain, and the reason of a crash, from the simulator's log. */
async function appLog(/** @type {string} */ udid, /** @type {number} */ started) {
  const { out } = await run("xcrun", ["simctl", "spawn", udid, "log", "show", "--start", `@${Math.floor(started / 1000)}`, "--style", "compact", "--predicate", 'process == "Prototype" AND (eventMessage BEGINSWITH "No " OR eventMessage CONTAINS "Fatal error" OR eventMessage CONTAINS "Terminating app")'], { timeout: 60_000 });
  const absent = new Map([...out.matchAll(/No (symbol|color|image) named '([^']+)' found/g)].map(([text, kind, name]) => [text, { kind, name }]));
  const crash = /(?:Fatal error|Terminating app).*/.exec(out)?.[0].slice(0, 500) ?? "";
  return { absent: [...absent.values()], crash };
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

// The prototype workspace: one `.prototypes/` folder per host project.
// Everything the skill writes stays in here; business code is only ever read.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const WORKSPACE_DIR = ".prototypes";
export const TEMPLATE_DIR = fileURLToPath(new URL("../../template/", import.meta.url));

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RESERVED = new Set(["systems", "reviews", "runtime"]);

/** An expected failure whose message is written for the calling agent. */
export class UserError extends Error {}

/**
 * @typedef {{ project: string, dir: string, cache: string }} Workspace
 * @typedef {string | { text: string, appOnly?: boolean }} HowTo  `appOnly`: works in the real app, but not in its pictures.
 * @typedef {{ id: string, title: string, howTo?: HowTo[], lightOnly?: boolean }} State  `lightOnly`: its picture is taken in light mode only.
 * @typedef {{ id: string, title: string, howTo?: HowTo[], params?: Record<string, string>, states?: State[] }} Page
 * @typedef {{ name: string, title: string, why: string, closest: string | null, howTo?: HowTo[] }} NewComponent
 *   Built for this prototype, because neither the project nor its design system has it. See components.mjs.
 * @typedef {{
 *   id: string, name: string, description?: string, platform: string, system: string,
 *   pages: Page[], flow: { from: string, to: string, action: string }[],
 *   components?: NewComponent[], missing: { name: string, note: string }[], locale?: string,
 *   sizes?: string[], window?: string,
 *   checked?: { at: string, revision: string }
 * }} Prototype  `sizes`: further ones to take pictures in. `window`: what a Mac app opens with. All in points, as "1000x700".
 * @typedef {{
 *   id: string, name: string, platform: string, kind: "public" | "project",
 *   sources: ({ dir: string } | { package: string })[],
 *   allow: string[], paths: Record<string, string[]>, tsconfig?: string,
 *   styles: string[], setup?: string,
 *   confirm?: boolean, library?: string, discovered?: boolean
 * }} System  `confirm`: the user must choose its components first. `library`: the
 *   public system that fills its gaps. `discovered`: its sources were found, not named.
 */

/** SKILL.md holds the only copy of the version; releases are tagged from it. */
export const skillVersion = (/** @type {string} */ skillDir) => fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8").match(/^ {2}version: "([^"]+)"/m)?.[1];

/** Nearest ancestor that already has a workspace, without leaving the git repository. */
export function findProject(/** @type {string} */ start) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, WORKSPACE_DIR))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir || fs.existsSync(path.join(dir, ".git"))) return path.resolve(start);
    dir = parent;
  }
}

/** @returns {Workspace} */
export function workspaceAt(/** @type {string} */ project) {
  const root = path.resolve(project);
  if (!fs.existsSync(root)) throw new UserError(`Project folder not found: ${root}`);
  const dir = path.join(fs.realpathSync(root), WORKSPACE_DIR);
  return { project: path.dirname(dir), dir, cache: path.join(dir, ".cache") };
}

/** The folder's name, or for a git worktree that of the repository's main folder: a worktree can be called anything. */
export function folderName(/** @type {Workspace} */ ws) {
  const git = path.join(ws.project, ".git");
  const main = fs.statSync(git, { throwIfNoEntry: false })?.isFile() ? /^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/]/.exec(fs.readFileSync(git, "utf8"))?.[1] : undefined;
  return path.basename(main ?? ws.project);
}

export function assertId(/** @type {string} */ id) {
  if (!ID.test(id) || RESERVED.has(id))
    throw new UserError(`Invalid id "${id}". Use lowercase letters, digits and dashes (not: ${[...RESERVED].join(", ")}).`);
  return id;
}

export const isInside = (/** @type {string} */ parent, /** @type {string} */ child) => {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

export const toPosix = (/** @type {string} */ file) => file.split(path.sep).join("/");

function readJson(/** @type {string} */ file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new UserError(`Cannot read ${file}: ${/** @type {Error} */ (error).message}`);
  }
}

/** Write through a temporary file so a reader never sees half a file. */
export function writeJson(/** @type {string} */ file, /** @type {unknown} */ value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temporary, file);
}

/** Every file under a folder, sorted, skipping dependencies and dot files. */
export function listFiles(/** @type {string} */ dir) {
  /** @type {string[]} */
  const files = [];
  const visit = (/** @type {string} */ current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  if (fs.existsSync(dir)) visit(dir);
  return files.sort();
}

/** The folder itself, and what git should not keep. */
export function prepareWorkspace(/** @type {Workspace} */ ws) {
  fs.mkdirSync(ws.dir, { recursive: true });
  const ignore = path.join(ws.dir, ".gitignore");
  if (!fs.existsSync(ignore)) fs.copyFileSync(path.join(TEMPLATE_DIR, "workspace", "gitignore"), ignore);
}

// ---- Prototypes ----

export const prototypeDir = (/** @type {Workspace} */ ws, /** @type {string} */ id) => path.join(ws.dir, assertId(id));

export function listPrototypeIds(/** @type {Workspace} */ ws) {
  if (!fs.existsSync(ws.dir)) return [];
  return fs
    .readdirSync(ws.dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && ID.test(e.name) && fs.existsSync(path.join(ws.dir, e.name, "prototype.json")))
    .map((e) => e.name)
    .sort();
}

const isText = (/** @type {unknown} */ value) => typeof value === "string" && value.trim() !== "";

const isHowTo = (/** @type {any} */ value) =>
  value === undefined ||
  (Array.isArray(value) && value.length >= 1 && value.length <= 3 &&
    value.every((line) => {
      const { text, appOnly } = typeof line === "string" ? { text: line, appOnly: undefined } : (line ?? {});
      return isText(text) && text.length <= 200 && [undefined, true, false].includes(appOnly);
    }));

const isSize = (/** @type {unknown} */ value) => typeof value === "string" && /^[1-9]\d{2,3}x[1-9]\d{2,3}$/.test(value);
const isSwiftUI = (/** @type {any} */ info) => info.platform === "swiftui" || info.platform === "swiftui-mac";

/** What only SwiftUI prototypes can say about their pictures. Whether a size can be taken depends on this Mac, so the check looks at that. */
function pictureProblems(/** @type {any} */ info, /** @type {any[]} */ pages) {
  /** @type {string[]} */
  const problems = [];
  const form = 'in points, written "WIDTHxHEIGHT", such as "1000x700"';
  if (info.sizes !== undefined) {
    const list = Array.isArray(info.sizes) ? info.sizes : [];
    if (!list.length || list.length > 4 || !list.every(isSize)) problems.push(`"sizes" must list 1 to 4 further sizes ${form}`);
    else if (new Set(list).size < list.length) problems.push(`"sizes" lists the same size twice`);
  }
  if (info.window !== undefined && info.platform === "swiftui-mac" && !isSize(info.window)) problems.push(`"window" must be the size the app opens with, ${form}`);
  for (const page of pages) {
    if (page?.lightOnly !== undefined) problems.push(`page "${page.id}": "lightOnly" is for states. The page itself is taken in every look`);
    for (const state of Array.isArray(page?.states) ? page.states : [])
      if (![undefined, true, false].includes(state?.lightOnly)) problems.push(`page "${page.id}", state "${state.id}": "lightOnly" must be true or false`);
  }
  return problems;
}

const COMPONENT = /^[A-Z][A-Za-z0-9]{0,63}$/;

function componentProblems(/** @type {unknown} */ list) {
  const form = '{ "name": "WeekGrid", "title": "Week time grid", "why": "...", "closest": "DatePicker", "howTo": ["..."] }';
  if (!Array.isArray(list)) return [`"components" must be a list of ${form}`];
  /** @type {string[]} */
  const problems = [];
  const seen = new Set();
  for (const item of list) {
    const name = String(item?.name);
    if (!COMPONENT.test(name)) problems.push(`new component "${name}": "name" is its name in the code, such as WeekGrid`);
    // Two names that differ only in their capitals are one folder on a Mac.
    if (seen.has(name.toLowerCase())) problems.push(`new component "${name}" is listed twice`);
    seen.add(name.toLowerCase());
    if (!isText(item?.title) || item.title.length > 60) problems.push(`new component "${name}" needs a "title" of a few words, for the user`);
    if (!isText(item?.why) || item.why.length > 400) problems.push(`new component "${name}" needs a "why": one or two sentences for the user on what the existing components cannot do`);
    if (item?.closest !== null && !isText(item?.closest)) problems.push(`new component "${name}" needs "closest": the name of the existing component that comes closest, or null when nothing does`);
    if (!isHowTo(item?.howTo)) problems.push(`new component "${name}": "howTo" must list 1 to 3 short lines, each a text or { "text": "...", "appOnly": true }`);
  }
  return problems;
}

/** Problems in an info file, phrased as instructions. */
export function infoProblems(/** @type {any} */ info, /** @type {string} */ id) {
  /** @type {string[]} */
  const problems = [];
  const need = (/** @type {unknown} */ ok, /** @type {string} */ message) => void (ok || problems.push(message));
  if (!info || typeof info !== "object") return ["must be a JSON object"];
  need(info.id === id, `"id" must equal the folder name "${id}"`);
  for (const key of ["name", "platform", "system"]) need(isText(info[key]), `"${key}" is required`);
  need(Array.isArray(info.pages) && info.pages.length > 0, `"pages" must list at least one page`);
  need(Array.isArray(info.flow), `"flow" must be a list of { from, to, action }`);
  need(Array.isArray(info.missing), `"missing" must be a list of { name, note } (use [] when nothing is missing)`);
  const pages = Array.isArray(info.pages) ? info.pages : [];
  const seen = new Set();
  for (const page of pages) {
    need(ID.test(page?.id ?? ""), `page id "${page?.id}" must use lowercase letters, digits and dashes`);
    need(isText(page?.title), `page "${page?.id}" needs a "title"`);
    need(!seen.has(page?.id), `page id "${page?.id}" is used twice`);
    seen.add(page?.id);
    need(page?.states === undefined || Array.isArray(page.states), `page "${page?.id}": "states" must be a list`);
    const howTo = `"howTo" must list 1 to 3 short lines, each a text or { "text": "...", "appOnly": true }`;
    need(isHowTo(page?.howTo), `page "${page?.id}": ${howTo}`);
    for (const state of Array.isArray(page?.states) ? page.states : []) {
      need(ID.test(state?.id ?? "") && isText(state?.title), `page "${page?.id}": each state needs an "id" and a "title"`);
      need(isHowTo(state?.howTo), `page "${page?.id}", state "${state?.id}": ${howTo}`);
    }
  }
  if (info.components !== undefined) problems.push(...componentProblems(info.components));
  if (isSwiftUI(info)) problems.push(...pictureProblems(info, pages));
  need(info.locale === undefined || /^[a-z]{2,3}(-[A-Z][a-z]{3})?_[A-Z]{2}$/.test(info.locale), `"locale" must look like en_US or zh-Hans_CN`);
  for (const step of Array.isArray(info.flow) ? info.flow : [])
    need(seen.has(step?.from) && seen.has(step?.to) && isText(step?.action), `flow step ${JSON.stringify(step)} must link two listed pages and name the action`);
  for (const gap of Array.isArray(info.missing) ? info.missing : [])
    need(isText(gap?.name) && isText(gap?.note), `missing entry ${JSON.stringify(gap)} needs "name" and "note"`);
  return problems;
}

/** What the reviewer will miss, for the check. `live`: the prototype itself runs on the review page. */
export function infoWarnings(/** @type {Prototype} */ info, /** @type {boolean} */ live) {
  const silent = info.pages.filter((page) => !page.howTo).map((page) => page.id);
  const mute = (info.components ?? []).filter((c) => !c.howTo).map((c) => c.name);
  const lines = [...info.pages.flatMap((page) => [page, ...(page.states ?? [])]), ...(info.components ?? [])].flatMap((part) => part.howTo ?? []);
  return [
    ...(silent.length ? [`prototype.json does not say how to use: ${silent.join(", ")}. Add "howTo" to each page, 1 to 3 short lines on what can be done there and how, first what cannot be seen on the screen (shortcuts, dragging, right-click).`] : []),
    ...(mute.length ? [`prototype.json does not say how to use the new ${mute.length === 1 ? "component" : "components"} ${mute.join(", ")}. Add "howTo", 1 to 3 short lines on what can be done with it and how, first what cannot be seen (dragging, double-click, keys).`] : []),
    ...(live && (info.sizes || info.window || info.pages.some((page) => page.states?.some((state) => state.lightOnly))) ? ['"sizes", "window" and "lightOnly" are for SwiftUI pictures and do nothing here.'] : []),
    ...(info.platform === "swiftui" && info.window ? ['"window" is the size a Mac app opens with. It does nothing for an iPhone; to take pictures on another iPhone, use "sizes".'] : []),
    ...(live && lines.some((line) => typeof line !== "string" && line.appOnly) ? [`"appOnly" is for SwiftUI pictures. This prototype runs on the review page, so everything in "howTo" must work there.`] : []),
  ];
}

/** The view of a new component. No page id starts with "+", so both share one space of names, in files and addresses too. */
export const viewId = (/** @type {string} */ name) => `+${name}`;

/** Everything that has pictures and that a comment can be about: the pages, and a sheet of samples for each new component. @returns {Page[]} */
export const viewsOf = (/** @type {Prototype} */ info) => [...info.pages, ...(info.components ?? []).map((c) => ({ id: viewId(c.name), title: c.title }))];

/** @returns {Prototype} */
export function readPrototype(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const file = path.join(prototypeDir(ws, id), "prototype.json");
  if (!fs.existsSync(file)) throw new UserError(`No prototype "${id}". Existing: ${listPrototypeIds(ws).join(", ") || "none"}.`);
  const info = readJson(file);
  const problems = infoProblems(info, id);
  if (problems.length) throw new UserError(`${WORKSPACE_DIR}/${id}/prototype.json:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  return info;
}

/** Identifies what a reviewer looked at: every source file, minus generated output. */
export function revisionOf(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const dir = prototypeDir(ws, id);
  const hash = createHash("sha256");
  for (const file of listFiles(dir)) {
    const name = toPosix(path.relative(dir, file));
    if (name.startsWith("screens/")) continue;
    hash.update(`${name}\0`);
    if (name === "prototype.json") {
      const { checked: _checked, ...info } = readJson(file);
      hash.update(JSON.stringify(info));
    } else hash.update(fs.readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

/** Called after a full pass: this is what puts a prototype into the collection. */
export function markChecked(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const info = readPrototype(ws, id);
  const revision = revisionOf(ws, id);
  if (info.checked?.revision === revision) return;
  info.checked = { at: new Date().toISOString(), revision };
  writeJson(path.join(prototypeDir(ws, id), "prototype.json"), info);
}

// ---- Design systems ----

/**
 * The id of the system with the project's own components for a platform. One that is there keeps its id, whatever it
 * is: up to version 0.4.0 the first was called "project" and only the next had its platform in the name. Prototypes
 * can be in a repository without their system; then it gets the id they use.
 */
export function projectSystem(/** @type {Workspace} */ ws, /** @type {string} */ platform) {
  const systems = listSystems(ws);
  const own = systems.find((s) => s.kind === "project" && s.platform === platform);
  if (own) return own.id;
  const used = listPrototypeIds(ws).flatMap((id) => {
    try {
      const info = readPrototype(ws, id);
      return info.platform === platform && /^project(-|$)/.test(info.system) && !systems.some((s) => s.id === info.system) ? [info.system] : [];
    } catch {
      // A broken one has its say when it is checked.
      return [];
    }
  });
  return used[0] ?? `project-${platform}`;
}

export const systemDir = (/** @type {Workspace} */ ws, /** @type {string} */ id) => path.join(ws.dir, "systems", assertId(id));

export function listSystems(/** @type {Workspace} */ ws) {
  const dir = path.join(ws.dir, "systems");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((id) => fs.existsSync(path.join(dir, id, "system.json")))
    .map((id) => readSystem(ws, id));
}

/** @returns {System} */
export function readSystem(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const file = path.join(systemDir(ws, id), "system.json");
  if (!fs.existsSync(file)) throw new UserError(`Design system "${id}" is not set up here. Run "systems" to see the options.`);
  return { allow: [], paths: {}, styles: [], ...readJson(file), id };
}

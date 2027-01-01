// New components: what neither the project nor its design system has, so the agent
// builds it inside the prototype. This file knows where they live, what an approval
// of the prototype means for them, and which of them have since reached the project.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readHistory, statusOf } from "./reviews.mjs";
import { UserError, WORKSPACE_DIR, listFiles, listPrototypeIds, prototypeDir, readPrototype, revisionOf, toPosix, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {import("./workspace.mjs").Prototype} Prototype
 * @typedef {import("./workspace.mjs").NewComponent} NewComponent
 * @typedef {{ name: string, prototype: string, hash: string, as: string, file: string, parameters?: string, at: string }} Added
 *   `hash`: of the files that were approved. `as` and `file`: its name and place in the project.
 *   `parameters`: what changed in them on the way, in words.
 */

const isSwift = (/** @type {Prototype} */ info) => info.platform.startsWith("swiftui");

/** The way out that every finding about hand-made controls names. */
export const NEW_COMPONENT = "If no existing component can do what the flow needs, make it a new component: references/new-components.md.";

/** The folder with all new components, as the platform writes it. */
export const componentsFolder = (/** @type {Prototype} */ info) => (isSwift(info) ? "Components" : "components");

/** One folder per component, so what goes to the project is exactly that folder, without the samples. */
export function componentPlace(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {string} */ name) {
  const dir = path.join(prototypeDir(ws, info.id), componentsFolder(info), name);
  const files = listFiles(dir);
  const isSamples = (/** @type {string} */ file) => (isSwift(info) ? path.basename(file) === `${name}Samples.swift` : path.basename(file).startsWith(`${name}.samples.`));
  const main = files.find((file) => path.parse(file).name === name && /\.(swift|[jt]sx)$/.test(file));
  return { dir, main, samples: files.find(isSamples), files: files.filter((file) => !isSamples(file)) };
}

/** What is wrong with the files of the new components, before anything reads them. */
export function placeProblems(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  /** @type {string[]} */
  const problems = [];
  const folder = componentsFolder(info);
  const [main, samples] = isSwift(info) ? [".swift", "Samples.swift"] : [".tsx", ".samples.tsx"];
  const declared = new Set((info.components ?? []).map((c) => c.name));
  for (const name of declared) {
    const place = componentPlace(ws, info, name);
    if (!place.main) problems.push(`prototype.json declares the new component "${name}", but ${folder}/${name}/${name}${main} does not exist.`);
    else if (!place.samples) problems.push(`The new component "${name}" has no samples. Write ${folder}/${name}/${name}${samples}.`);
  }
  // Samples are only written for a new component. A folder without them is the prototype's own affair.
  const dir = path.join(prototypeDir(ws, info.id), folder);
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    if (!declared.has(name) && !name.startsWith(".") && fs.statSync(path.join(dir, name)).isDirectory() && componentPlace(ws, info, name).samples)
      problems.push(`${folder}/${name} is a new component that prototype.json does not declare. Add { "name": "${name}", "title": "...", "why": "...", "closest": "..." } to "components".`);
  return problems;
}

/** Tells two versions of a component apart. Without the samples: they stay in the prototype. */
export function hashOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {string} */ name) {
  const { dir, files } = componentPlace(ws, info, name);
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${toPosix(path.relative(dir, file))}\0`).update(fs.readFileSync(file)).update("\0");
  return hash.digest("hex").slice(0, 16);
}

/** Written by the walk, next to the pictures: the pages and states that show a component, by its name. */
export const savedSeen = "components.json";

/** @returns {Record<string, string[]>} */
export function readSeen(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const file = path.join(prototypeDir(ws, id), "screens", savedSeen);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

// ---- What reached the project ----

// Beside the prototypes and not in them: an approval covers every file of a prototype.
const addedFile = (/** @type {Workspace} */ ws) => path.join(ws.dir, "components.json");

/** @returns {Added[]} */
export function readAdded(/** @type {Workspace} */ ws) {
  const file = addedFile(ws);
  if (!fs.existsSync(file)) return [];
  try {
    const { added } = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(added)) return added;
  } catch {
    // Fall through: overwriting it would forget what the user approved.
  }
  throw new UserError(`${WORKSPACE_DIR}/components.json is damaged. It says which new components are in the project; repair it.`);
}

export function saveAdded(/** @type {Workspace} */ ws, /** @type {Added} */ entry) {
  const others = readAdded(ws).filter((a) => a.name !== entry.name || a.hash !== entry.hash);
  writeJson(addedFile(ws), { added: [...others, entry] });
}

/**
 * Recorded by the agent that added it, never guessed from a name. It counts for the files that
 * were approved, also as a copy in another prototype, and not for a later version of them.
 */
export const addedOf = (/** @type {Added[]} */ list, /** @type {string} */ name, /** @type {string} */ hash) => list.find((a) => a.name === name && a.hash === hash);

/** Whether its code is in the project's folder, whatever branch that is on. */
export function isHere(/** @type {Workspace} */ ws, /** @type {Added} */ added) {
  const file = path.join(ws.project, added.file);
  return fs.existsSync(file) && names(added, fs.readFileSync(file, "utf8"));
}

const names = (/** @type {Added} */ added, /** @type {string} */ text) => new RegExp(`\\b${added.as}\\b`).test(text);

/**
 * @typedef {{ state: "merged" | "branch" | "here" | "gone", branch?: string, main?: string }} Place
 *   `merged`: on the project's main branch. `branch`: only on the one that is checked out. `here`: in the
 *   folder, and nothing says more, because there is no git or no main branch. `gone`: in neither.
 */

/** @type {Map<string, { until: number, place: Place }>} */
const places = new Map();

/** What this computer really knows about it: a pull request can still be open, or can have been refused. @returns {Place} */
export function placeOf(/** @type {Workspace} */ ws, /** @type {Added} */ added) {
  // The page asks every two seconds, and git answers in some milliseconds, so not every time.
  const key = [ws.project, added.file, added.as].join("\0");
  const known = places.get(key);
  if (known && known.until > Date.now()) return known.place;
  const place = lookUp(ws, added);
  places.set(key, { until: Date.now() + 2000, place });
  return place;
}

/** @returns {Place} */
function lookUp(/** @type {Workspace} */ ws, /** @type {Added} */ added) {
  const git = (/** @type {string[]} */ ...args) => {
    const { status, stdout } = spawnSync("git", args, { cwd: ws.project, encoding: "utf8", maxBuffer: 1e8, timeout: 5000 });
    return status === 0 ? stdout : null;
  };
  const here = isHere(ws, added);
  const head = git("symbolic-ref", "--short", "refs/remotes/origin/HEAD")?.trim().replace(/^origin\//, "");
  const main = [head, "main", "master"].find((name) => name && (git("rev-parse", "-q", "--verify", `refs/remotes/origin/${name}`) ?? git("rev-parse", "-q", "--verify", `refs/heads/${name}`)));
  if (!main) return { state: here ? "here" : "gone" };
  // What the others have counts. A local main can be ahead of it or behind.
  const shared = git("rev-parse", "-q", "--verify", `refs/remotes/origin/${main}`) ? `refs/remotes/origin/${main}` : `refs/heads/${main}`;
  const text = git("show", `${shared}:./${added.file}`);
  if (text !== null && names(added, text)) return { state: "merged", main };
  return here ? { state: "branch", main, branch: git("branch", "--show-current")?.trim() || undefined } : { state: "gone", main };
}

// ---- Other prototypes ----

/** @typedef {{ id: string, info: Prototype, component: NewComponent, hash: string, status: import("./reviews.mjs").Status, added?: Added }} Known */

/** The new components of all prototypes, without those whose files cannot be read. @returns {Known[]} */
export function knownComponents(/** @type {Workspace} */ ws) {
  const added = readAdded(ws);
  return listPrototypeIds(ws).flatMap((id) => {
    try {
      const info = readPrototype(ws, id);
      if (!info.components?.length) return [];
      const status = statusOf(readHistory(ws, id), revisionOf(ws, id));
      return info.components.map((component) => {
        const hash = hashOf(ws, info, component.name);
        return { id, info, component, hash, status, added: addedOf(added, component.name, hash) };
      });
    } catch {
      return [];
    }
  });
}

const family = (/** @type {string} */ platform) => (platform.startsWith("swiftui") ? "swift" : platform);

/** What the agent should know before it invents one a second time, or "". */
export function describeKnown(/** @type {Workspace} */ ws, /** @type {string} */ platform) {
  const open = knownComponents(ws).filter((k) => !(k.added && isHere(ws, k.added)) && family(k.info.platform) === family(platform));
  if (!open.length) return "";
  return [
    "New components in other prototypes, not in the project yet. Need the same? Copy the folder unchanged and declare it under the same name:",
    ...open.map((k) => `  ${k.component.name} (${k.component.title}), ${k.status === "approved" ? "approved" : "not approved yet"}: ${toPosix(path.relative(ws.project, componentPlace(ws, k.info, k.component.name).dir))}`),
  ].join("\n");
}

/** The same name for something else, or for another version of it. */
export function nameClashes(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const known = (info.components?.length ? knownComponents(ws) : []).filter((k) => k.id !== info.id && family(k.info.platform) === family(info.platform));
  return (info.components ?? []).flatMap((c) => {
    const hash = hashOf(ws, info, c.name);
    const other = known.find((k) => k.component.name === c.name && k.hash !== hash);
    if (!other) return [];
    const from = toPosix(path.relative(ws.project, componentPlace(ws, other.info, c.name).dir));
    return [`The prototype "${other.id}" has another new component "${c.name}"${other.status === "approved" ? ", which the user has approved" : ""}. Is it the same? Then copy ${from} unchanged. Is it something else? Then give this one another name. Only when the user asked for a change here may the two differ.`];
  });
}

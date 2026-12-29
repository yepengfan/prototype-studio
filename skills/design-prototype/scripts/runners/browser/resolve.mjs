// Path aliases, shared by the checker and the build so both see the same files.
import fs from "node:fs";
import path from "node:path";
import { isInside, readSystem, systemDir } from "../../lib/workspace.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 */

/** Parse JSON with comments and trailing commas, as tsconfig files allow. */
function readJsonc(/** @type {string} */ file) {
  const text = fs.readFileSync(file, "utf8");
  const clean = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "").replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string ?? "");
  try {
    return JSON.parse(clean);
  } catch {
    return {};
  }
}

/** Aliases of one tsconfig, following local `extends` and `references`. */
function aliasesOf(/** @type {string} */ file, seen = new Set()) {
  /** @type {Record<string, string[]>} */
  const paths = {};
  if (seen.has(file) || !fs.existsSync(file)) return paths;
  seen.add(file);
  const config = readJsonc(file);
  const dir = path.dirname(file);
  const linked = [...[config.extends ?? []].flat(), ...(config.references ?? []).map((/** @type {{ path: string }} */ r) => r.path)];
  for (const link of linked) {
    if (!link.startsWith(".")) continue;
    let target = path.resolve(dir, link);
    if (!target.endsWith(".json")) target = fs.existsSync(`${target}.json`) ? `${target}.json` : path.join(target, "tsconfig.json");
    Object.assign(paths, aliasesOf(target, seen));
  }
  const { baseUrl = ".", paths: own = {} } = config.compilerOptions ?? {};
  for (const [pattern, targets] of Object.entries(own)) paths[pattern] = /** @type {string[]} */ (targets).map((t) => path.resolve(dir, baseUrl, t));
  return paths;
}

/** The host's alias configuration, with absolute targets. */
export function hostTsconfig(/** @type {string} */ project) {
  const file = ["tsconfig.json", "jsconfig.json"].map((name) => path.join(project, name)).find((candidate) => fs.existsSync(candidate));
  return { file, paths: file ? aliasesOf(file) : {} };
}

/** The public system that fills the gaps of the project's own, or null. */
export const libraryOf = (/** @type {Workspace} */ ws, /** @type {System} */ system) => (system.library ? readSystem(ws, system.library) : null);

/** Every alias a prototype may use, with absolute targets. @returns {Record<string, string[]>} */
export function aliases(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const dir = systemDir(ws, system.id);
  const own = Object.fromEntries(Object.entries(system.paths).map(([pattern, targets]) => [pattern, targets.map((t) => path.resolve(dir, t))]));
  return {
    ...(system.tsconfig ? aliasesOf(path.resolve(dir, system.tsconfig)) : {}),
    ...own,
    // Under a name of its own: the project probably uses "@/" for itself.
    ...(system.library ? { "@library/*": [path.join(systemDir(ws, system.library), "*")] } : {}),
    "@prototype/runtime": [path.join(ws.dir, "runtime", "index.tsx")],
  };
}

/** The aliases that hold inside one file: the library's files keep using the library's own. */
export function aliasesFor(/** @type {Workspace} */ ws, /** @type {System} */ system, /** @type {string} */ importer) {
  const library = libraryOf(ws, system);
  return aliases(ws, library && isInside(systemDir(ws, library.id), importer) ? library : system);
}

/** Other imports a prototype may use, such as icons. */
export const allowed = (/** @type {Workspace} */ ws, /** @type {System} */ system) => [...system.allow, ...(libraryOf(ws, system)?.allow ?? []).map((pattern) => pattern.replace(/^@\//, "@library/"))];

/** Stylesheets with absolute paths. The project's come last, so they win. */
export const stylesOf = (/** @type {Workspace} */ ws, /** @type {System} */ system) => [libraryOf(ws, system), system].flatMap((s) => (s ? s.styles.map((style) => path.resolve(systemDir(ws, s.id), style)) : []));

/** Text matched by `*`, "" for an exact match, or null. */
export function matchPattern(/** @type {string} */ pattern, /** @type {string} */ text) {
  const star = pattern.indexOf("*");
  if (star < 0) return pattern === text ? "" : null;
  const [head, tail] = [pattern.slice(0, star), pattern.slice(star + 1)];
  return text.length >= head.length + tail.length && text.startsWith(head) && text.endsWith(tail) ? text.slice(head.length, text.length - tail.length) : null;
}

/** Shortest alias import for a file, or null. */
export function importPath(/** @type {Record<string, string[]>} */ paths, /** @type {string} */ file) {
  const bare = file.replace(/(\/index)?\.[cm]?[jt]sx?$/, "");
  const found = Object.entries(paths).flatMap(([pattern, targets]) =>
    targets.flatMap((target) => {
      const rest = matchPattern(target, bare);
      return rest === null ? [] : [pattern.replace("*", rest)];
    }),
  );
  return found.sort((a, b) => a.length - b.length)[0] ?? null;
}

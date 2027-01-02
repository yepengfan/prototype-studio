// Compiles a prototype (or just the project's packages) without opening Xcode,
// signing anything or starting a simulator. Build files stay in one folder on
// this Mac, shared by all projects, so the space they take has a limit.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { UserError } from "../../lib/workspace.mjs";
import { writeProject } from "./project.mjs";
import { IPHONE, isMac, targetOf } from "./platforms.mjs";
import { HOME, inWords, megabytes, run, tryLock, withLock } from "./tools.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {{ file: string, line: number, message: string }} CompileError
 * @typedef {{ code: number | null, errors: CompileError[], out: string, products: string, args: string[] }} Build
 */

const BUILDS = path.join(HOME, "builds");
/** Prototypes whose build files are kept, and separately the component lists. Mac builds have their own share. */
const KEEP = { prototype: 3, components: 1, mac: 3, macparts: 1 };

export const arch = process.arch === "x64" ? "x86_64" : "arm64";

/**
 * Build, then run `use` while nobody else can touch the build files.
 * @template T
 * @param {Workspace} ws
 * @param {"prototype" | "components"} what
 * @param {string} id
 * @param {Omit<Parameters<typeof writeProject>[1], "target">} content
 * @param {(build: Build) => Promise<T>} use
 * @param {() => Error} [busy]  What to throw instead of waiting for another check of it.
 * @returns {Promise<T>}
 */
export async function withBuild(ws, what, id, content, use, busy) {
  const platform = content.platform ?? IPHONE;
  const target = targetOf(platform);
  const version = await target.version();
  /** @type {keyof typeof KEEP} */
  const kind = !isMac(platform) ? what : what === "prototype" ? "mac" : "macparts";
  const name = `${kind}-${id}-${ownerOf(ws)}`;
  return withLock(`build-${name}`, busy ?? `Another check of "${id}" is running. Waiting for it to finish ...`, async () => {
    const dir = path.join(BUILDS, name);
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date();
    fs.utimesSync(dir, now, now);
    await prune(kind, name);
    const project = writeProject(path.join(ws.cache, what === "prototype" ? id : `components-${id}`, "xcode"), { ...content, target: version });
    const args = ["-project", project, "-scheme", "Prototype", "-derivedDataPath", dir, "-parallel-testing-enabled", "NO", `ARCHS=${arch}`, "CODE_SIGNING_ALLOWED=NO", "CODE_SIGN_IDENTITY=", "COMPILER_INDEX_STORE_ENABLE=NO"];
    // A package that names only iOS would be built for a macOS from before SwiftUI. Here it runs on this one.
    if (isMac(platform)) args.push(`MACOSX_DEPLOYMENT_TARGET=${version}`);
    const leftovers = (content.packages ?? []).map((used) => emptyFolders(path.join(used.path, ".swiftpm")));
    const { code, out } = await run("xcodebuild", [content.walk?.length ? "build-for-testing" : "build", "-destination", target.destination, "-quiet", ...args]);
    if (!isMac(platform) && code !== 0 && /iOS [\d.]+ is not installed|Unable to find a destination/.test(out)) throw new UserError(`Xcode cannot build for iPhone yet:\n${out.trim().slice(-800)}\nOpen Xcode > Settings > Components and install iOS. It is several gigabytes, so ask the user first.`);
    try {
      return await use({ code, out, errors: compileErrors(out), products: path.join(dir, "Build/Products", target.products), args });
    } finally {
      for (const undo of leftovers) undo();
    }
  });
}

/** Xcode leaves an empty .swiftpm/xcode in a package it builds. Removes it, unless it was there before. */
function emptyFolders(/** @type {string} */ folder) {
  if (fs.existsSync(folder)) return () => {};
  return () => {
    try {
      for (const empty of [path.join(folder, "xcode"), folder]) fs.rmdirSync(empty);
    } catch {
      // Not there, or no longer empty: then it is not ours to remove.
    }
  };
}

/** Exported for the tests. @returns {CompileError[]} */
export function compileErrors(/** @type {string} */ out) {
  const found = [...out.matchAll(/^(\/.+?):(\d+):(?:\d+:)? (?:fatal )?error: (.*)$/gm)].map(([, file, line, message]) => ({ file, line: Number(line), message }));
  return found.filter((e, i) => found.findIndex((o) => o.file === e.file && o.line === e.line && o.message === e.message) === i);
}

/** What went wrong when the compiler named no file. */
export const buildProblem = (/** @type {string} */ out) => {
  const lines = out.split("\n").filter((line) => /error:/.test(line) && !/^\S+ \S+ xcodebuild\[/.test(line));
  return (lines.length ? [...new Set(lines)].slice(0, 8).join("\n") : out.trim().slice(-1500)).trim();
};

/** Drop the oldest build files, but never those of a check that is running. */
async function prune(/** @type {keyof typeof KEEP} */ kind, /** @type {string} */ current) {
  const others = builds().filter((name) => name.startsWith(`${kind}-`) && name !== current);
  const age = (/** @type {string} */ name) => fs.statSync(path.join(BUILDS, name)).mtimeMs;
  for (const name of others.sort((a, b) => age(b) - age(a)).slice(KEEP[kind] - 1)) await remove(name);
}

/** How a project's build files end, so that everybody can tell which are theirs. */
const ownerOf = (/** @type {Workspace} */ ws) => createHash("sha256").update(ws.dir).digest("hex").slice(0, 10);

const builds = () => (fs.existsSync(BUILDS) ? fs.readdirSync(BUILDS) : []);

async function remove(/** @type {string} */ name) {
  const release = await tryLock(`build-${name}`);
  if (!release) return false;
  fs.rmSync(path.join(BUILDS, name), { recursive: true, force: true });
  release();
  return true;
}

/** Build files of this project, and of all others. */
export function buildUse(/** @type {Workspace} */ ws) {
  const use = (/** @type {string[]} */ names) => ({ count: names.length, size: names.reduce((sum, name) => sum + megabytes(path.join(BUILDS, name)), 0) });
  return { own: use(builds().filter((name) => isOwn(ws, name))), others: use(builds().filter((name) => !isOwn(ws, name))) };
}
const isOwn = (/** @type {Workspace} */ ws, /** @type {string} */ name) => name.endsWith(`-${ownerOf(ws)}`);

/** What reading the project's components left on this Mac, in words. */
export const componentsUse = (/** @type {Workspace} */ ws, /** @type {import("../../lib/workspace.mjs").System} */ system) =>
  `It keeps ${inWords(megabytes(path.join(BUILDS, `${isMac(system.platform) ? "macparts" : "components"}-${system.id}-${ownerOf(ws)}`)))} of build files in ${BUILDS}, so that the next time is faster. Remove this project's: storage --clean`;

/** @returns {Promise<string[]>} the builds that are in use and stayed. `all`: also those of other projects. */
export async function removeBuilds(/** @type {Workspace} */ ws, all = false) {
  const kept = [];
  for (const name of builds().filter((each) => all || isOwn(ws, each))) if (!(await remove(name))) kept.push(name);
  return kept;
}

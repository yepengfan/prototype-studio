// Running Xcode's command line tools, and the folder on this Mac that all
// projects share: one simulator, a few build caches and the locks around them.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserError } from "../../lib/workspace.mjs";

/** With links followed, because macOS lists running programs by their real path. @returns {string} */
function real(/** @type {string} */ folder) {
  try {
    return fs.realpathSync(folder);
  } catch {
    const parent = path.dirname(folder);
    return parent === folder ? folder : path.join(real(parent), path.basename(folder));
  }
}

export const HOME = real(process.env.PROTO_SWIFTUI_HOME ?? path.join(os.homedir(), "Library/Caches/design-prototype"));

/** @type {Set<import("node:child_process").ChildProcess>} */
const children = new Set();
/** @type {Set<() => void>} */
const cleanups = new Set();

/** Undo something if this process is stopped halfway, for example by an agent's time limit. */
export async function withCleanup(/** @type {() => void} */ undo, /** @type {() => Promise<any>} */ action) {
  if (!process.listenerCount("SIGTERM"))
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
      process.on(signal, () => {
        for (const child of children) child.kill("SIGKILL");
        for (const cleanup of cleanups) cleanup();
        process.exit(130);
      });
  cleanups.add(undo);
  try {
    return await action();
  } finally {
    cleanups.delete(undo);
  }
}

/**
 * Run a tool and collect its output. Never throws on a failing exit code.
 * @param {string} command @param {string[]} args
 * @param {{ env?: Record<string, string>, cwd?: string, timeout?: number }} [options]
 * @returns {Promise<{ code: number | null, out: string }>}
 */
export function run(command, args, { env = {}, cwd, timeout } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, timeout, killSignal: "SIGKILL", env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    let out = "";
    const collect = (/** @type {Buffer} */ chunk) => void (out += chunk);
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (error) => resolve({ code: null, out: error.message }));
    child.on("close", (code) => {
      children.delete(child);
      resolve({ code, out });
    });
  });
}

/** Run a tool that should not fail. */
export async function must(/** @type {string} */ command, /** @type {string[]} */ args, options = {}) {
  const { code, out } = await run(command, args, options);
  if (code !== 0) throw new UserError(`"${command} ${args.join(" ")}" failed:\n${out.trim().slice(-2000)}`);
  return out;
}

/** What a small tool prints, or "". */
export const spawnText = (/** @type {string} */ command, /** @type {string[]} */ args) => (spawnSync(command, args, { encoding: "utf8" }).stdout ?? "").trim();

/** Why a kind of SwiftUI prototype cannot be used on this machine, or null. */
export function unavailable(platform = "swiftui") {
  const why = withoutXcode();
  if (why || platform !== "swiftui-mac") return why;
  // An iPhone prototype brings its own iOS. A Mac prototype runs on this Mac itself.
  const version = spawnText("sw_vers", ["-productVersion"]);
  return Number.parseInt(version, 10) >= OLDEST_MACOS ? null : `Mac prototypes need macOS ${OLDEST_MACOS} or newer, because they run on this Mac itself; it has ${version}. iPhone, web and mobile prototypes work here.`;
}

/** The oldest macOS a Mac prototype can run on: the first with this look and these components. */
const OLDEST_MACOS = 26;

/** @type {string | null | undefined} */
let reason;
function withoutXcode() {
  if (reason !== undefined) return reason;
  const hint = "Web and mobile prototypes work without it.";
  if (process.platform !== "darwin") reason = `SwiftUI prototypes need a Mac with Xcode; this is not a Mac. ${hint}`;
  else {
    const { status, stderr, error } = spawnSync("xcodebuild", ["-version"], { encoding: "utf8" });
    const why = (error?.message ?? stderr ?? "").trim().split("\n")[0];
    reason = status === 0 ? null : `SwiftUI prototypes need Xcode, and it does not run here (${why}). Install Xcode from the App Store, open it once, and try again. ${hint}`;
  }
  return reason;
}

export function requireXcode(/** @type {string} */ platform) {
  const why = unavailable(platform);
  if (why) throw new UserError(why);
}

/**
 * Hold a lock that every process on this Mac respects. The system releases it
 * when this process ends in any way, so a crash cannot block later checks.
 * @template T
 * @param {string} name @param {string | (() => Error)} waiting  Shown when someone else holds it, or the error to throw instead of waiting.
 * @param {() => Promise<T>} action
 * @returns {Promise<T>}
 */
export async function withLock(name, waiting, action) {
  let held = await tryLock(name);
  if (!held) {
    if (typeof waiting === "function") throw waiting();
    console.error(waiting);
    held = await tryLock(name, true);
  }
  if (!held) throw new UserError(`Could not take the lock ${name} in ${HOME}/locks.`);
  try {
    return await action();
  } finally {
    held();
  }
}

/**
 * @param {string} name @param {boolean | number} wait  Seconds, or as long as it takes.
 * @returns {Promise<(() => void) | null>} the function that releases it, or null when it is taken
 */
export function tryLock(name, wait = false) {
  const file = path.join(HOME, "locks", name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return new Promise((resolve) => {
    // cat ends when its input closes, which also happens when this process dies.
    const child = spawn("/usr/bin/lockf", ["-k", "-s", ...(wait === true ? [] : ["-t", String(Number(wait))]), file, "sh", "-c", "echo held; exec cat"], { stdio: ["pipe", "pipe", "ignore"], detached: true });
    child.stdout.once("data", () => resolve(() => void child.stdin.end()));
    child.on("close", () => resolve(null));
    child.on("error", () => resolve(null));
  });
}

export const inWords = (/** @type {number} */ size) => (size < 100 ? `${Math.ceil(size)} MB` : `${(size / 1000).toFixed(1)} GB`);

/** Size of files and folders on disk, in megabytes. Not rounded: many small ones add up. */
export function megabytes(/** @type {string} */ file) {
  if (!fs.existsSync(file)) return 0;
  return Number(spawnSync("du", ["-sk", file], { encoding: "utf8" }).stdout?.split("\t")[0] ?? 0) / 1024;
}

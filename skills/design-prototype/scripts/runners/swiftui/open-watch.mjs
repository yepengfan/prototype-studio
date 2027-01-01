// Shuts down the simulator of "Open the app" when nobody uses it any more: soon after its
// window was closed, or an hour after somebody last used that. Started with each opening,
// outlives it, and ends with the simulator or when a later opening has started the next one.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeJson } from "../../lib/workspace.mjs";
import { isOn, shutDown } from "./simulator.mjs";
import { HOME } from "./tools.mjs";
import { attention, hide, viewers } from "./viewer.mjs";

const EVERY = 15_000;
/** Long enough to write a review in between, or to have lunch. */
const UNUSED = 60 * 60_000;
/** Looks without a window before it counts as closed: one of them can go wrong. */
const GONE = 2;
/** So many more before there was any window. A busy Mac needs its time to draw the first one. */
const OPENING = 8;
/** Who watches now. */
const NOTE = path.join(HOME, "open-watch.json");

/**
 * Exported for the tests.
 * @typedef {{ at: number, pids: number[], attention: ReturnType<typeof attention> }} Look  `at`: when, in milliseconds.
 * @typedef {{ used: number, gone: number }} Memory  When somebody last used it, and how many looks in a row found no window.
 * @returns {Memory & { close: boolean }}
 */
export function judge(/** @type {Memory} */ memory, /** @type {Look} */ { at, pids, attention }) {
  const gone = pids.length && attention?.windows !== 0 ? 0 : memory.gone + 1;
  const used = attention && pids.includes(attention.front) ? Math.max(memory.used, at - attention.idle * 1000) : memory.used;
  return { used, gone, close: gone > GONE || at - used > UNUSED };
}

/** What a watcher begins with. Exported for the tests. @returns {Memory} */
export const fresh = (/** @type {number} */ now) => ({ used: now, gone: -OPENING });

/**
 * Called while the simulator is held for an opening, so the watcher before this one cannot shut it
 * down in between: when it starts, in case the opening fails, and again when its window has been
 * asked for, because the first one has seen no window for as long as the start took.
 */
export function watch(/** @type {string} */ udid, /** @type {string} */ set) {
  const watcher = randomUUID();
  writeJson(NOTE, { watcher });
  spawn(process.execPath, [fileURLToPath(import.meta.url), watcher, udid, set], { detached: true, stdio: "ignore", cwd: HOME }).unref();
}

function isWatching(/** @type {string} */ watcher) {
  try {
    return JSON.parse(fs.readFileSync(NOTE, "utf8")).watcher === watcher;
  } catch {
    return false;
  }
}

async function main(/** @type {string} */ watcher, /** @type {string} */ udid, set = "") {
  /** @type {Memory & { close?: boolean }} */
  let memory = fresh(Date.now());
  while (isWatching(watcher)) {
    const pids = viewers(udid);
    const now = attention(pids);
    memory = judge(memory, { at: Date.now(), pids, attention: now });
    if (memory.close && (await shutDown(udid, set, () => !isWatching(watcher)))) break;
    await new Promise((resolve) => setTimeout(resolve, EVERY));
    // When simctl cannot tell, it may still be on.
    if (!(await isOn(udid, set).catch(() => true))) break;
  }
  // Without a simulator our copy of its window's app is of no use, unless the user has opened something else in it.
  if (isWatching(watcher) && (attention(viewers(udid))?.windows ?? 2) < 2) hide(udid);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2], process.argv[3], process.argv[4]);

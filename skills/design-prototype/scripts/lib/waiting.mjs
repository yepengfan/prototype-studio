// How the agent hears that the user sent something. The page cannot wake an agent,
// so the agent runs `wait`: a process that ends when there is news. It watches the
// review files, not the server, so a restarted server does not matter to it. Two
// small files in `.cache` let the page say truthfully whether an agent was told:
//   waiting.json  exists, and is touched all the time, while an agent is waiting
//   told.json     what an agent has already been handed, by prototype
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { threadsOf } from "./questions.mjs";
import { readHistory, verdictsOf } from "./reviews.mjs";
import { listPrototypeIds, readPrototype, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {import("./reviews.mjs").Review} Review
 * @typedef {{ key: string, entry: Review | import("./questions.mjs").Thread }} Request  Something the user sent that still stands.
 * @typedef {Record<string, string[]>} Told
 */

const TICK = 500;
/** Longer than a tick by far, so a busy machine does not look like nobody is there. */
const SILENT = 4000;
const SHELL = /^-?(ba|z|da|fi|k|c|tc)?sh$/;

const waitingFile = (/** @type {Workspace} */ ws) => path.join(ws.cache, "waiting.json");
const toldFile = (/** @type {Workspace} */ ws) => path.join(ws.cache, "told.json");

/** @returns {any} */
function read(/** @type {string} */ file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Open questions, and the last review unless a revision has answered it. @returns {Request[]} */
export function requestsOf(/** @type {import("./reviews.mjs").Entry[]} */ history) {
  const last = verdictsOf(history).at(-1);
  return [
    ...(last?.type === "review" ? [{ key: `review-${history.indexOf(last)}`, entry: last }] : []),
    ...threadsOf(history).filter((thread) => thread.open).map((thread) => ({ key: thread.last, entry: thread })),
  ];
}

const isApproval = (/** @type {Request} */ { entry }) => "verdict" in entry && entry.verdict === "approved";

/** @returns {Told} */
export const readTold = (/** @type {Workspace} */ ws) => read(toldFile(ws)) ?? {};
export const isTold = (/** @type {Told} */ told, /** @type {string} */ id, /** @type {string} */ key) => Boolean(told[id]?.includes(key));

/** Every prototype's requests. One damaged or half-written file must not silence the others. */
function allRequests(/** @type {Workspace} */ ws) {
  return listPrototypeIds(ws).flatMap((id) => {
    try {
      readPrototype(ws, id);
      return [{ id, requests: requestsOf(readHistory(ws, id)) }];
    } catch {
      return [];
    }
  });
}

/** Remember what the agent was handed. What no longer stands is forgotten. */
export function markTold(/** @type {Workspace} */ ws, /** @type {{ id: string, requests: Request[] }[]} */ handed) {
  /** @type {Told | null} */
  const before = read(toldFile(ws));
  // Kept as it is for a prototype that cannot be read at this moment.
  /** @type {Told} */
  const told = Object.fromEntries(listPrototypeIds(ws).flatMap((id) => (before?.[id] ? [[id, before[id]]] : [])));
  for (const { id, requests } of allRequests(ws)) {
    const now = handed.find((h) => h.id === id)?.requests ?? [];
    // Approvals from before an agent ever listened are not news.
    const known = requests.filter((r) => (before ? isTold(before, id, r.key) : isApproval(r)) || now.some((n) => n.key === r.key));
    if (known.length) told[id] = known.map((r) => r.key);
    else delete told[id];
  }
  writeJson(toldFile(ws), told);
}

/** What the user sent since an agent last looked. */
export function newsFor(/** @type {Workspace} */ ws) {
  const told = readTold(ws);
  return allRequests(ws)
    .map(({ id, requests }) => ({ id, requests: requests.filter((r) => !isTold(told, id, r.key)) }))
    .filter(({ requests }) => requests.length);
}

/** Whether an agent is waiting right now. A killed one stops touching its file. */
export function isListening(/** @type {Workspace} */ ws) {
  const touched = fs.statSync(waitingFile(ws), { throwIfNoEntry: false })?.mtimeMs;
  return touched !== undefined && Date.now() - touched < SILENT;
}

/** End a waiting command and return once it is gone. */
export async function stopWaiting(/** @type {Workspace} */ ws) {
  const pid = read(waitingFile(ws))?.pid;
  if (!isListening(ws)) return;
  fs.rmSync(waitingFile(ws), { force: true });
  for (let i = 0; i < 40 && pid && isAlive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 100));
}

function isAlive(/** @type {number} */ pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === "EPERM";
  }
}

/**
 * The shells around this process and the agent that started them. When the agent is
 * killed, its shells live on, so looking at the direct parent alone is not enough.
 */
function starters() {
  /** @type {number[]} */
  const found = [];
  try {
    for (let pid = process.ppid; pid > 1; ) {
      found.push(pid);
      const [, parent, command] = execFileSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8" }).trim().match(/^(\d+)\s+(.*)$/) ?? [];
      if (!command || !SHELL.test(path.basename(command))) break;
      pid = Number(parent);
    }
  } catch {
    // Windows, or no ps: the direct parent has to do.
  }
  return found;
}

/**
 * Wait until the user sends something.
 * @param {number} minutes
 * @returns {Promise<{ end: "news", news: ReturnType<typeof newsFor> } | { end: "time" | "stopped" | "replaced" | "alone" }>}
 */
export async function waitForNews(/** @type {Workspace} */ ws, minutes) {
  const file = waitingFile(ws);
  // Before anyone hears that it listens: an agent killed after that has to be known already.
  const [parent, above] = [process.ppid, starters()];
  // Approvals given before anyone ever listened are settled.
  if (!fs.existsSync(toldFile(ws))) markTold(ws, []);
  // One at a time: a second one takes over, and the first ends by itself.
  writeJson(file, { pid: process.pid });
  const isMine = () => read(file)?.pid === process.pid;
  const leave = () => void (isMine() && fs.rmSync(file, { force: true }));
  for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM", "SIGHUP"]))
    process.once(signal, () => {
      leave();
      process.exit(0);
    });
  const until = Date.now() + minutes * 60_000;
  try {
    for (;;) {
      if (!isMine()) return { end: fs.existsSync(file) ? "replaced" : "stopped" };
      if (process.ppid !== parent || !above.every(isAlive)) return { end: "alone" };
      const news = newsFor(ws);
      if (news.length) return { end: "news", news };
      if (Date.now() > until) return { end: "time" };
      try {
        fs.utimesSync(file, new Date(), new Date());
      } catch (error) {
        // Stopped since the look above. The next look says so.
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT") throw error;
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, TICK));
    }
  } finally {
    leave();
  }
}

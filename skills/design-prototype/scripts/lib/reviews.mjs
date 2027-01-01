// Review files live in `.prototypes/reviews/<id>.json`, outside the prototype's
// own folder, so regenerating a prototype can never lose the user's comments.
// The file is an append-only list; the status is derived from it. Questions and
// answers are in the same list, see questions.mjs, and never change the status.
import fs from "node:fs";
import path from "node:path";
import { UserError, WORKSPACE_DIR, assertId, prototypeDir, readPrototype, revisionOf, viewsOf, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {{ page: string | null, state?: string, set?: string, text: string }} Comment
 *   `page`: a page, "+" and the name of a new component, or null for the whole flow.
 * @typedef {{ type: "review", at: string, revision: string, verdict: "approved" | "changes", comments: Comment[] }} Review
 * @typedef {{ type: "revision", at: string, revision: string, note: string }} Revision
 * @typedef {import("./questions.mjs").Question | import("./questions.mjs").Answer} Talk
 * @typedef {Review | Revision | Talk} Entry
 * @typedef {"pending" | "changes" | "approved"} Status
 */

const reviewFile = (/** @type {Workspace} */ ws, /** @type {string} */ id) => path.join(ws.dir, "reviews", `${assertId(id)}.json`);

/** @returns {Entry[]} */
export function readHistory(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const file = reviewFile(ws, id);
  if (!fs.existsSync(file)) return [];
  try {
    const { history } = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(history)) return history;
  } catch {
    // Fall through: never treat a damaged file as empty, that would overwrite comments.
  }
  throw new UserError(`${WORKSPACE_DIR}/reviews/${id}.json is damaged. Repair it by hand; it holds the user's comments.`);
}

/** The reviews and revisions, which alone decide the status. @returns {(Review | Revision)[]} */
export const verdictsOf = (/** @type {Entry[]} */ history) => history.filter((entry) => entry.type === "review" || entry.type === "revision");

/** An approval only covers the revision that was approved. @returns {Status} */
export function statusOf(/** @type {Entry[]} */ history, /** @type {string} */ revision) {
  const last = verdictsOf(history).at(-1);
  if (last?.type !== "review") return "pending";
  if (last.verdict === "changes") return "changes";
  return last.revision === revision ? "approved" : "pending";
}

/**
 * Add one entry, made from the history as it is on disk. The page's server and the
 * agent's commands write the same file, so one waits for the other.
 */
export function append(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {(history: Entry[]) => Entry} */ make) {
  const lock = path.join(ws.cache, `${assertId(id)}.lock`);
  fs.mkdirSync(ws.cache, { recursive: true });
  for (let tries = 0; ; tries++) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EEXIST") throw error;
      // Writing takes milliseconds: a lock this old was left behind by a process that died.
      if (tries > 200) fs.rmSync(lock, { recursive: true, force: true });
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    const history = readHistory(ws, id);
    writeJson(reviewFile(ws, id), { history: [...history, make(history)] });
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

/** What a comment or question is about, as sent by the page. Refuses what this prototype does not have. */
export function readTarget(/** @type {Workspace} */ ws, /** @type {import("./workspace.mjs").Prototype} */ info, /** @type {any} */ input) {
  const page = input?.page ?? null;
  const found = viewsOf(info).find((p) => p.id === page);
  if (page !== null && !found) throw new UserError("Refers to an unknown page.");
  const state = input?.state;
  if (state !== undefined && !found?.states?.some((s) => s.id === state)) throw new UserError("Refers to an unknown state.");
  // Which look the user had in front of them, such as dark-large or light-1000x700.
  const set = input?.set;
  if (set !== undefined && !(typeof set === "string" && /^[a-z]+(-([a-z]+|\d+x\d+))?$/.test(set) && fs.existsSync(path.join(prototypeDir(ws, info.id), "screens", set)))) throw new UserError("Refers to an unknown look.");
  return { page, ...(state ? { state } : {}), ...(set ? { set } : {}) };
}

export function readText(/** @type {unknown} */ value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 5000) throw new UserError("A text needs 1 to 5000 characters.");
  return text;
}

/** Record the user's verdict. Only the collection server calls this. */
export function addReview(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {any} */ input) {
  const info = readPrototype(ws, id);
  const { verdict, revision } = input ?? {};
  if (verdict !== "approved" && verdict !== "changes") throw new UserError("Unknown verdict.");
  const current = revisionOf(ws, id);
  if (revision !== current) throw new UserError("STALE");
  if (!Array.isArray(input.comments) || input.comments.length > 100) throw new UserError("Comments must be a list.");
  const comments = input.comments.map((/** @type {any} */ comment) => ({ ...readTarget(ws, info, comment), text: readText(comment?.text) }));
  if (verdict === "changes" && comments.length === 0) throw new UserError("Say what should change.");
  append(ws, id, () => ({ type: "review", at: new Date().toISOString(), revision: current, verdict, comments }));
}

/** Send a revised prototype back to the user, with a note on what changed. */
export function resubmit(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ note) {
  const info = readPrototype(ws, id);
  const last = verdictsOf(readHistory(ws, id)).at(-1);
  const revision = revisionOf(ws, id);
  if (!note?.trim()) throw new UserError(`Say what changed: resubmit ${id} --note "..."`);
  if (last?.type !== "review") throw new UserError(`"${id}" has no review to answer.`);
  if (last.revision === revision) throw new UserError(`"${id}" has not changed since the review.`);
  if (info.checked?.revision !== revision) throw new UserError(`Run "check ${id}" first; the current version has not passed.`);
  append(ws, id, () => ({ type: "revision", at: new Date().toISOString(), revision, note: note.trim() }));
}

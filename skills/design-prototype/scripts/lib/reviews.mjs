// Review files live in `.prototypes/reviews/<id>.json`, outside the prototype's
// own folder, so regenerating a prototype can never lose the user's comments.
// The file is an append-only list; the status is derived from it.
import fs from "node:fs";
import path from "node:path";
import { UserError, WORKSPACE_DIR, assertId, prototypeDir, readPrototype, revisionOf, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {{ page: string | null, state?: string, set?: string, text: string }} Comment
 * @typedef {{ type: "review", at: string, revision: string, verdict: "approved" | "changes", comments: Comment[] }} Review
 * @typedef {{ type: "revision", at: string, revision: string, note: string }} Revision
 * @typedef {"pending" | "changes" | "approved"} Status
 */

const reviewFile = (/** @type {Workspace} */ ws, /** @type {string} */ id) => path.join(ws.dir, "reviews", `${assertId(id)}.json`);

/** @returns {(Review | Revision)[]} */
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

/** An approval only covers the revision that was approved. @returns {Status} */
export function statusOf(/** @type {(Review | Revision)[]} */ history, /** @type {string} */ revision) {
  const last = history.at(-1);
  if (last?.type !== "review") return "pending";
  if (last.verdict === "changes") return "changes";
  return last.revision === revision ? "approved" : "pending";
}

const append = (/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {Review | Revision} */ entry) =>
  writeJson(reviewFile(ws, id), { history: [...readHistory(ws, id), entry] });

/** Record the user's verdict. Only the collection server calls this. */
export function addReview(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {any} */ input) {
  const info = readPrototype(ws, id);
  const { verdict, revision } = input ?? {};
  if (verdict !== "approved" && verdict !== "changes") throw new UserError("Unknown verdict.");
  const current = revisionOf(ws, id);
  if (revision !== current) throw new UserError("STALE");
  if (!Array.isArray(input.comments) || input.comments.length > 100) throw new UserError("Comments must be a list.");
  const pages = new Map(info.pages.map((page) => [page.id, new Set(page.states?.map((state) => state.id))]));
  const comments = input.comments.map((/** @type {any} */ comment) => {
    const page = comment?.page ?? null;
    const text = typeof comment?.text === "string" ? comment.text.trim() : "";
    const state = comment?.state;
    if (page !== null && !pages.has(page)) throw new UserError("Comment refers to an unknown page.");
    if (state !== undefined && !pages.get(page)?.has(state)) throw new UserError("Comment refers to an unknown state.");
    // Which look of a Mac window the user had in front of them.
    const set = comment?.set;
    if (set !== undefined && !(typeof set === "string" && /^[a-z]+(-[a-z]+)?$/.test(set) && fs.existsSync(path.join(prototypeDir(ws, id), "screens", set)))) throw new UserError("Comment refers to an unknown look.");
    if (!text || text.length > 5000) throw new UserError("Each comment needs 1 to 5000 characters.");
    return { page, ...(state ? { state } : {}), ...(set ? { set } : {}), text };
  });
  if (verdict === "changes" && comments.length === 0) throw new UserError("Say what should change.");
  append(ws, id, { type: "review", at: new Date().toISOString(), revision: current, verdict, comments });
}

/** Send a revised prototype back to the user, with a note on what changed. */
export function resubmit(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ note) {
  const info = readPrototype(ws, id);
  const history = readHistory(ws, id);
  const revision = revisionOf(ws, id);
  if (!note?.trim()) throw new UserError(`Say what changed: resubmit ${id} --note "..."`);
  if (history.at(-1)?.type !== "review") throw new UserError(`"${id}" has no review to answer.`);
  if (history.at(-1)?.revision === revision) throw new UserError(`"${id}" has not changed since the review.`);
  if (info.checked?.revision !== revision) throw new UserError(`Run "check ${id}" first; the current version has not passed.`);
  append(ws, id, { type: "revision", at: new Date().toISOString(), revision, note: note.trim() });
}

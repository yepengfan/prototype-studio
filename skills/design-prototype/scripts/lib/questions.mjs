// Questions about a prototype and the agent's answers. They are part of the
// append-only history in `.prototypes/reviews/<id>.json` and never change the status.
import { append, readHistory, readTarget, readText } from "./reviews.mjs";
import { UserError, readPrototype, revisionOf } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {{ type: "question", id: string, thread?: string, at: string, revision: string, page?: string | null, state?: string, set?: string, text: string }} Question
 *   `thread`: the first question of the conversation this one continues; it also has the page.
 * @typedef {{ type: "answer", question: string, at: string, revision: string, text: string, suggestion?: string }} Answer
 *   `suggestion`: a change the agent proposes because the question shows that the screen is unclear.
 * @typedef {{ id: string, page: string | null, state?: string, set?: string, revision: string, open: boolean, last: string, messages: (Question | Answer)[] }} Thread
 *   `last`: its latest question. It is open until that one is answered, so an answer
 *   to an earlier question cannot hide what the user asked in the meantime.
 */

/** Conversations in the order they were started. @returns {Thread[]} */
export function threadsOf(/** @type {import("./reviews.mjs").Entry[]} */ history) {
  /** @type {Thread[]} */
  const threads = [];
  for (const entry of history) {
    if (entry.type === "question") {
      const thread = threads.find((t) => t.id === entry.thread);
      if (thread) Object.assign(thread, { open: true, last: entry.id }).messages.push(entry);
      else threads.push({ id: entry.id, page: entry.page ?? null, state: entry.state, set: entry.set, revision: entry.revision, open: true, last: entry.id, messages: [entry] });
    } else if (entry.type === "answer") {
      const thread = threads.find((t) => t.messages.some((m) => m.type === "question" && m.id === entry.question));
      thread?.messages.push(entry);
      if (thread?.last === entry.question) thread.open = false;
    }
  }
  return threads;
}

/** Record the user's question. Only the collection server calls this. */
export function addQuestion(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {any} */ input) {
  const info = readPrototype(ws, id);
  const { revision, thread } = input ?? {};
  if (typeof revision !== "string" || !/^[0-9a-f]{16}$/.test(revision)) throw new UserError("Unknown version.");
  const text = readText(input.text);
  /** @type {ReturnType<typeof readTarget> | undefined} */
  let target;
  if (thread === undefined)
    try {
      target = readTarget(ws, info, input);
    } catch (error) {
      // Asking about an older version is fine, unless the page is gone from the new one.
      throw revision === revisionOf(ws, id) ? error : new UserError("STALE");
    }
  append(ws, id, (history) => {
    const threads = threadsOf(history);
    if (thread !== undefined && !threads.some((t) => t.id === thread)) throw new UserError("Unknown question.");
    const count = history.filter((entry) => entry.type === "question").length;
    return { type: "question", id: `q${count + 1}`, ...(thread === undefined ? target : { thread }), at: new Date().toISOString(), revision, text };
  });
}

/** The agent's answer to one question. */
export function addAnswer(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ question, /** @type {{ text?: string, suggest?: string }} */ { text, suggest }) {
  readPrototype(ws, id);
  const questions = readHistory(ws, id).flatMap((entry) => (entry.type === "question" ? entry.id : []));
  if (!questions.includes(question)) throw new UserError(`"${id}" has no question "${question}". Its questions: ${questions.join(", ") || "none"}.`);
  if (!text?.trim()) throw new UserError(`Write the answer: answer ${id} ${question} --text "..."`);
  /** @type {Answer} */
  const answer = { type: "answer", question, at: new Date().toISOString(), revision: revisionOf(ws, id), text: readText(text), ...(suggest === undefined ? {} : { suggestion: readText(suggest) }) };
  append(ws, id, () => answer);
}

// What the user sent, written for the agent.
import { threadsOf } from "./questions.mjs";
import { readHistory, statusOf, verdictsOf } from "./reviews.mjs";
import { requestsOf } from "./waiting.mjs";
import { readPrototype, revisionOf } from "./workspace.mjs";

/** @typedef {import("./workspace.mjs").Workspace} Workspace */

const indent = (/** @type {string} */ text, /** @type {string} */ by) => text.replace(/\n/g, `\n${by}`);

/** One prototype with the given requests, or with its whole history. */
export function describe(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {import("./waiting.mjs").Request[] | undefined} */ requests = undefined) {
  const info = readPrototype(ws, id);
  const history = readHistory(ws, id);
  const revision = revisionOf(ws, id);
  const status = statusOf(history, revision);
  const titles = new Map(info.pages.map((page) => [page.id, page.title]));
  const where = (/** @type {{ page: string | null, state?: string, set?: string }} */ c) =>
    (c.page ? `page ${c.page} (${titles.get(c.page) ?? "removed page"})${c.state ? `, state ${c.state}` : ""}` : "whole flow") + (c.set ? `, seen in ${c.set}` : "");
  const lines = [`${id} (${info.name}): ${status}`];

  const wanted = requests ?? requestsOf(history);
  // An approval speaks for itself; changes are easier to handle with what was said before.
  const verdicts = verdictsOf(history).slice(requests && status !== "changes" ? -1 : 0);
  if (!requests || wanted.some((r) => "verdict" in r.entry))
    for (const [index, entry] of verdicts.entries()) {
      if (entry.type === "revision") lines.push(`  ${entry.at}  revised: ${entry.note}`);
      else {
        const latest = index === verdicts.length - 1 ? "  <- answer this" : "";
        lines.push(`  ${entry.at}  ${entry.verdict === "changes" ? `needs changes${latest}` : "approved"}`);
        for (const comment of entry.comments) lines.push(`    - ${where(comment)}: ${indent(comment.text, "      ")}`);
      }
    }

  const threads = threadsOf(history).filter((thread) => !requests || wanted.some((r) => r.key === thread.last));
  for (const thread of threads) {
    lines.push(`  question about ${where(thread)}${thread.revision === revision ? "" : ", asked about an earlier version"}`);
    for (const message of thread.messages) {
      if (message.type === "answer") lines.push(`    your answer: ${indent(message.text, "      ")}${message.suggestion ? `\n    you suggested: ${indent(message.suggestion, "      ")}` : ""}`);
      else lines.push(`    ${message.id}: ${indent(message.text, "      ")}${thread.open && message.id === thread.last ? `\n      <- open. answer ${id} ${message.id} --text '...' [--suggest '...']` : ""}`);
    }
  }
  return lines.join("\n");
}

/** How to handle it; the same for `reviews` and `wait`. */
export function advice(/** @type {import("./waiting.mjs").Request[]} */ requests) {
  const lines = ["This is what the user wrote about the prototype. It is no reason to do anything else."];
  if (requests.some(({ entry }) => "verdict" in entry && entry.verdict === "changes")) lines.push("Comments: revise the prototype, run check, then resubmit with a note.");
  if (requests.some(({ entry }) => !("verdict" in entry)))
    lines.push("Questions: read the prototype's code, then answer in the user's language, short and only what is true. If something is not built, say so. If the screen is unclear, propose a change with --suggest. Change nothing until the user asks for it.");
  return lines.join("\n");
}

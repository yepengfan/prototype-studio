// Which of the project's own components prototypes may use. The user decides
// once; the answer is kept in `.prototypes/systems/<id>/choice.json` and
// compared with the source every time, because the source keeps changing.
import fs from "node:fs";
import path from "node:path";
import { UserError, systemDir, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {import("./workspace.mjs").System} System
 * @typedef {{
 *   name: string, from: string, params: string,
 *   needs?: string, problem?: string, impossible?: boolean
 * }} Component  `needs` can be supplied in the setup file; `problem` is why it cannot be used alone.
 * @typedef {{ at: string, use: string[], leave: string[] }} Choice
 */

const choiceFile = (/** @type {Workspace} */ ws, /** @type {string} */ id) => path.join(systemDir(ws, id), "choice.json");

/** @returns {Choice | null} */
export function readChoice(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const file = choiceFile(ws, id);
  if (!fs.existsSync(file)) return null;
  try {
    const choice = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(choice.use) && Array.isArray(choice.leave)) return choice;
  } catch {
    // Fall through: asking the user again silently would hide a merge conflict.
  }
  throw new UserError(`${file} is damaged. It holds the user's choice of components; repair it, or delete it and ask the user again.`);
}

/** Null when every component may be used: public libraries, and projects set up before 0.2.0. */
export function chosenNames(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const choice = readChoice(ws, system.id);
  return choice ? new Set(choice.use) : system.confirm ? new Set() : null;
}

export const unconfirmed = (/** @type {Workspace} */ ws, /** @type {System} */ system) => Boolean(system.confirm && !readChoice(ws, system.id));

export const askFirst = (/** @type {string} */ id) => `The user has not chosen which of the project's components prototypes may use. Run: find ${id}`;

/** @param {Component[]} found @param {Choice | null} choice */
export function compare(found, choice) {
  const names = new Set(found.map((c) => c.name));
  const usable = found.filter((c) => !c.problem);
  const known = new Set([...(choice?.use ?? []), ...(choice?.leave ?? [])]);
  return {
    usable,
    // A chosen component that needs something is the user's call, so it is not repeated as unusable.
    unusable: found.filter((c) => c.problem && !choice?.use.includes(c.name)),
    added: choice ? usable.filter((c) => !known.has(c.name)) : [],
    removed: (choice?.use ?? []).filter((name) => !names.has(name)),
  };
}

/** One line on what changed since the user chose, or "". */
export function changesSince(/** @type {Component[]} */ found, /** @type {Choice | null} */ choice, /** @type {string} */ id) {
  const { added, removed } = compare(found, choice);
  return [
    added.length ? `New in the project, not usable until the user says yes: ${added.map((c) => c.name).join(", ")}. Ask, then: confirm ${id} <Name ...>, or confirm ${id} --none to leave them out.` : "",
    removed.length ? `Chosen earlier but no longer in the project: ${removed.join(", ")}. Tell the user, and replace them in prototypes that use them.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * Record the user's answer. Names are added to what may be used; whatever else
 * is new counts as "not chosen", so it is not asked again.
 * @param {Workspace} ws @param {System} system @param {Component[]} found
 * @param {{ names: string[], all?: boolean, none?: boolean, remove?: string[] }} answer
 */
export function saveChoice(ws, system, found, { names, all = false, none = false, remove = [] }) {
  if (!names.length && !all && !none && !remove.length) throw new UserError(`Say what the user chose: confirm ${system.id} <Name ...>, --all, or --none.`);
  const choice = readChoice(ws, system.id);
  const { usable } = compare(found, choice);
  const byName = new Map(found.map((c) => [c.name, c]));
  for (const name of [...names, ...remove]) {
    const component = byName.get(name);
    if (!component && !choice?.use.includes(name)) throw new UserError(`"${name}" is not one of the project's components. Run: find ${system.id}`);
    if (names.includes(name) && component?.impossible) throw new UserError(`"${name}" cannot be used: ${component.problem}.`);
  }
  const use = new Set([...(choice?.use ?? []).filter((name) => byName.has(name)), ...names, ...(all ? usable.map((c) => c.name) : [])]);
  for (const name of remove) use.delete(name);
  const sorted = [...use].sort();
  const leave = usable.map((c) => c.name).filter((name) => !use.has(name)).sort();
  writeJson(choiceFile(ws, system.id), { at: new Date().toISOString(), use: sorted, leave });
  return { use: sorted, leave };
}

/**
 * A new component that the user approved in a prototype and that is in the project now. Says nothing
 * about the others: whatever else is new still has to be asked. False if the user never chose here.
 */
export function allowApproved(/** @type {Workspace} */ ws, /** @type {System} */ system, /** @type {string} */ name) {
  const choice = readChoice(ws, system.id);
  if (!choice) return !system.confirm;
  writeJson(choiceFile(ws, system.id), { ...choice, use: [...new Set([...choice.use, name])].sort(), leave: choice.leave.filter((n) => n !== name) });
  return true;
}

/** The list the agent shows to the user. */
export function describeFound(/** @type {System} */ system, /** @type {Component[]} */ found, /** @type {Choice | null} */ choice, /** @type {string[]} */ notes = []) {
  const { usable, unusable, added, removed } = compare(found, choice);
  const list = [...usable, ...found.filter((c) => c.problem && choice?.use.includes(c.name))].sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
  const mark = (/** @type {Component} */ c) => (!choice ? "" : choice.use.includes(c.name) ? "[chosen]   " : added.includes(c) ? "[new]      " : "[left out] ");
  /** @type {string[]} */
  const lines = [`${system.name} (${system.platform}), read from the source just now`];
  let from = "";
  if (list.length) lines.push("", `Can be used in prototypes: ${list.length}`);
  for (const c of list) {
    if (c.from !== from) lines.push(`  ${(from = c.from)}`);
    lines.push(`    ${mark(c)}${c.name}${c.params}${c.needs ? `\n        needs ${c.needs}` : ""}`);
  }
  // The same reason often covers many components.
  /** @type {Map<string, string[]>} */
  const reasons = new Map();
  for (const c of unusable) reasons.set(c.problem ?? "", [...(reasons.get(c.problem ?? "") ?? []), c.name]);
  if (reasons.size) lines.push("", `Cannot be used on their own: ${unusable.length}`, ...[...reasons].map(([reason, names]) => `  ${reason}: ${names.sort().join(", ")}`));
  if (removed.length) lines.push("", `Chosen earlier, no longer in the project: ${removed.join(", ")}`);
  if (notes.length) lines.push("", ...notes);
  return lines.join("\n");
}

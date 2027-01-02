// Which of the project's own components prototypes may use. The user decides
// once; the answer is kept in `.prototypes/systems/<id>/choice.json` and
// compared with the source every time, because the source keeps changing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UserError, skillVersion, systemDir, writeJson } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {import("./workspace.mjs").System} System
 * @typedef {{
 *   name: string, from: string, params: string,
 *   needs?: string, problem?: string, impossible?: boolean, hint?: string,
 *   place?: string, part?: string, condition?: string, unblocked?: boolean
 * }} Component  `needs` can be supplied in the setup file; `problem` is why it cannot be used alone; `hint` is for the user to weigh.
 *   `place`: its module or folder. `part`: what it is if it is no component by itself, such as a shape. `condition`: the #if it
 *   depends on, when that cannot be decided. `unblocked`: versions up to 0.4.0 said that it cannot be used.
 * @typedef {{ at: string, version?: string, use: string[], leave: string[] }} Choice  `version`: of the skill that saved it. Up to 0.4.0 none is there.
 */

const VERSION = skillVersion(fileURLToPath(new URL("../../", import.meta.url)));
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

/** Said above what may be looked at before the user chose: to explain the list, not to build with it. */
export const onlyToLook = (/** @type {string} */ id) => `The user has not chosen yet, so this is only for explaining the components to them. "create" and "check" refuse them until the choice is recorded: confirm ${id} <Name ...>`;
/** The same for one that the user did not choose, or was not asked about yet. */
export const notChosen = (/** @type {string} */ id, /** @type {string} */ name) => `${name}: NOT CHOSEN by the user, so only to look at. To use it, ask them, then: confirm ${id} ${name}`;

/** @param {Component[]} found @param {Choice | null} choice */
export function compare(found, choice) {
  const names = new Set(found.map((c) => c.name));
  const usable = found.filter((c) => !c.problem);
  const known = new Set([...(choice?.use ?? []), ...(choice?.leave ?? [])]);
  return {
    usable,
    // A chosen component that needs something is the user's call, so it is not repeated as unusable.
    unusable: found.filter((c) => c.problem && !choice?.use.includes(c.name)),
    // A choice from an older version does not name what that version held back. It is not new, so the user is not asked about it.
    added: choice ? usable.filter((c) => !known.has(c.name) && (choice.version || !c.unblocked)) : [],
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
  writeJson(choiceFile(ws, system.id), { at: new Date().toISOString(), version: VERSION, use: sorted, leave });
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

/** Names in lines that are short enough to read. */
function wrapped(/** @type {string} */ start, /** @type {string[]} */ names) {
  const lines = [start];
  for (const [i, name] of names.entries()) {
    const word = `${name}${i < names.length - 1 ? "," : ""}`;
    const last = /** @type {string} */ (lines.at(-1));
    if (last !== start && last.length + word.length > 110) lines.push(`${" ".repeat(start.length - start.trimStart().length + 2)}${word}`);
    else lines[lines.length - 1] = `${last} ${word}`;
  }
  return lines;
}

/** @template T @param {T[]} list @param {(item: T) => string} key */
const groups = (list, key) => {
  /** @type {Map<string, T[]>} */
  const found = new Map();
  for (const item of list) found.set(key(item), [...(found.get(key(item)) ?? []), item]);
  return [...found];
};

/** The list the agent shows to the user. `all`: with the parts that are no components by themselves. */
export function describeFound(/** @type {System} */ system, /** @type {Component[]} */ found, /** @type {Choice | null} */ choice, /** @type {string[]} */ notes = [], all = false) {
  const { usable, unusable, added, removed } = compare(found, choice);
  const list = [...usable, ...found.filter((c) => c.problem && choice?.use.includes(c.name))].sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
  const mark = (/** @type {Component} */ c) => (!choice ? "" : choice.use.includes(c.name) ? "[chosen]   " : added.includes(c) ? "[new]      " : "[left out] ");
  /** @type {string[]} */
  const lines = [`${system.name} (${system.platform}), read from the source just now`];
  let from = "";
  if (list.length) lines.push("", `Can be used in prototypes: ${list.length}`);
  for (const c of list) {
    if (c.from !== from) lines.push(`  ${(from = c.from)}`);
    lines.push(`    ${mark(c)}${c.name}${c.params}${c.needs ? `\n        needs ${c.needs}` : ""}${c.hint ? `\n        ${c.hint}` : ""}`);
  }
  // The same reason often covers many components. Those the user can still choose by name come first.
  const parts = unusable.filter((c) => c.part);
  const real = unusable.filter((c) => !c.part).sort((a, b) => Number(a.impossible ?? false) - Number(b.impossible ?? false));
  const byPlace = (/** @type {Component[]} */ some) =>
    groups(some, (c) => c.place ?? c.from).sort(([a], [b]) => a.localeCompare(b)).flatMap(([place, each]) => wrapped(`    ${place}:`, each.map((c) => `${c.name}${c.condition ? ` (only with ${c.condition})` : ""}`).sort()));
  if (real.length) lines.push("", `Cannot be used on their own: ${real.length}`);
  for (const [reason, some] of groups(real, (c) => c.problem ?? "")) lines.push(`  ${some.length}: ${reason}`, ...byPlace(some));
  if (parts.length) {
    const kinds = groups(parts, (c) => c.part ?? "").sort(([a], [b]) => a.localeCompare(b));
    const many = (/** @type {string} */ kind, /** @type {number} */ count) => `${count} ${count === 1 ? kind : kind.replace(/^\w+/, "$&s")}`;
    lines.push("", `${real.length ? "Also not usable" : "Not usable"}, and no components by themselves: ${kinds.map(([kind, some]) => many(kind, some.length)).join(", ")}.${all ? "" : ` To see them: find ${system.id} --all`}`);
    if (all) for (const [kind, some] of kinds) lines.push(`  ${many(kind, some.length)}`, ...byPlace(some));
  }
  if (removed.length) lines.push("", `Chosen earlier, no longer in the project: ${removed.join(", ")}`);
  if (notes.length) lines.push("", ...notes);
  return lines.join("\n");
}

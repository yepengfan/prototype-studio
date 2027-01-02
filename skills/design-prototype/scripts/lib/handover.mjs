// What an approval starts for new components: the agent proposes them to the project the
// way that project works. The skill prints what goes there and checks what arrived; the
// project's own files are only ever read here.
import fs from "node:fs";
import path from "node:path";
import { runnerFor } from "../runners/index.mjs";
import { allowApproved } from "./choices.mjs";
import { componentPlace, hashOf, isHere, knownComponents, readSeen, saveAdded } from "./components.mjs";
import { threadsOf } from "./questions.mjs";
import { readHistory, statusOf, verdictsOf } from "./reviews.mjs";
import { UserError, isInside, listFiles, listSystems, prototypeDir, readPrototype, revisionOf, systemDir, toPosix, viewId } from "./workspace.mjs";

/**
 * @typedef {import("./workspace.mjs").Workspace} Workspace
 * @typedef {import("./workspace.mjs").Prototype} Prototype
 * @typedef {import("./components.mjs").Known} Known
 */

/** The prototype with its new components, if the user has approved exactly these files. */
function approved(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const info = readPrototype(ws, id);
  if (!info.components?.length) throw new UserError(`"${id}" has no new components, so nothing goes to the project.`);
  const history = readHistory(ws, id);
  const status = statusOf(history, revisionOf(ws, id));
  if (status === "changes") throw new UserError(`The user asked for changes on "${id}". Handle them first: reviews ${id}`);
  if (status !== "approved") throw new UserError(`${verdictsOf(history).some((e) => e.type === "review" && e.verdict === "approved") ? `"${id}" has changed since the user approved it` : `The user has not approved "${id}"`}. Only what they approved may be proposed to the project. Nothing was printed or recorded.`);
  return { info, history };
}

/** Everything the agent needs to propose the components, as text. */
export async function describeHandover(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const { info, history } = approved(ws, id);
  const runner = runnerFor(info.platform);
  const known = knownComponents(ws);
  const relative = (/** @type {string} */ file) => toPosix(path.relative(ws.project, file));
  const seen = readSeen(ws, id);
  const systems = listSystems(ws).filter((s) => s.kind === "project" && s.platform === info.platform);
  const places = systems.flatMap((s) => s.sources.flatMap((source) => ("dir" in source ? [relative(path.resolve(systemDir(ws, s.id), /** @type {{ dir: string }} */ (source).dir))] : [])));
  /** @type {string[]} */
  const lines = [`The user approved "${info.name}" with ${info.components?.length === 1 ? "a new component" : `${info.components?.length} new components`}.`];
  let open = 0;
  for (const c of info.components ?? []) {
    const place = componentPlace(ws, info, c.name);
    const own = known.find((k) => k.id === id && k.component.name === c.name);
    lines.push("", `${c.name} (${c.title})`);
    if (own?.added && isHere(ws, own.added)) {
      lines.push(`  Already in the project's code here as ${own.added.as}, in ${own.added.file}. Nothing to add.`);
      continue;
    }
    open++;
    if (own?.added) lines.push(`  Recorded as ${own.added.as} in ${own.added.file}, but that is not in this folder. Look for its pull request first: it may be on another branch, or the user may have refused it. If they refused it, do not propose it again unless they ask.`);
    lines.push(`  Why: ${c.why}`, `  Closest existing component: ${c.closest ?? "none"}`);
    lines.push(`  Parameters: ${(await runner.parametersOf(ws, info.system, place.main ?? "", c.name))?.join("; ") || "could not be read"}`);
    lines.push("  Files that go to the project:", ...place.files.map((f) => `    ${relative(f)}`));
    lines.push(`  Samples, for the project's own previews, stories or tests if it has such: ${relative(place.samples ?? "")}`);
    lines.push(`  Used on: ${placesOf(info, seen[c.name] ?? []) || "unknown"}`);
    const pictures = picturesOf(ws, id, viewId(c.name));
    if (pictures.length) lines.push("  What the user approved, to compare yours with:", ...pictures.map((f) => `    ${relative(f)}`));
    const said = saidAbout(history, viewId(c.name));
    if (said.length) lines.push("  What the user said about it:", ...said.map((s) => `    ${s.replaceAll("\n", "\n      ")}`));
    for (const other of known.filter((k) => k.id !== id && k.component.name === c.name)) {
      if (other.hash === own?.hash) lines.push(`  The prototype "${other.id}" has the same one. The project gets it once.`);
      else if (other.added) lines.push(`  The project already has one from "${other.id}", as ${other.added.as} in ${other.added.file}. Propose the difference as a change to that, not a second component.`);
      else lines.push(`  The prototype "${other.id}" has a different version${other.status === "approved" ? ", also approved" : ""}. The project gets one that serves both; if they contradict each other, ask the user.`);
    }
  }
  if (!open) return lines.join("\n");
  lines.push(
    "",
    places.length ? `The project's components that prototypes use are in: ${places.join(", ")}` : "The skill does not know where the project keeps its components. Look for it in the project.",
    "",
    "Propose them to the project now, in a pull request of their own. This is the one exception to \"never change business code for a prototype\", and it is exactly this wide:",
    "- Only add the components above, and what they need to work where the project keeps its components: an export, a translation, a preview or story, tests. Do not put them on any page of the product, and change no other component.",
    "- Follow the project: its own instructions for agents, names, folders, styles, tests and checks. Rewrite what does not fit. What the user approved is how it looks and behaves; that stays.",
    "- Leave the prototype as it is, or its approval is gone.",
    "- Use the project's usual way to propose a change. If you find none, ask the user how they want it. Never merge it yourself.",
    "",
    "When the code is in the project's folder, also before the pull request is merged, record it, one by one. This builds or reads the project's components, changes files in .prototypes/ and says which; they belong into the same pull request:",
    `  handover ${id} --added <Name> [--as <NameInTheProject>] [--file <path>]`,
  );
  return lines.join("\n");
}

/** "Set the water (also: Turned to more)": pages and states as the user knows them. */
function placesOf(/** @type {Prototype} */ info, /** @type {string[]} */ images) {
  return info.pages
    .flatMap((page) => {
      const states = images.flatMap((image) => (image.startsWith(`${page.id}--`) ? [page.states?.find((s) => s.id === image.slice(page.id.length + 2))?.title ?? image] : []));
      if (!states.length && !images.includes(page.id)) return [];
      return [`${page.title}${states.length ? ` (${images.includes(page.id) ? "also" : "only"}: ${states.join(", ")})` : ""}`];
    })
    .join("; ");
}

/** The pictures of its samples, one in each look. */
function picturesOf(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ view) {
  const screens = path.join(prototypeDir(ws, id), "screens");
  if (!fs.existsSync(screens)) return [];
  return fs.readdirSync(screens).sort().flatMap((set) => [".png", ".avif"].map((kind) => path.join(screens, set, view + kind)).filter((file) => fs.existsSync(file)));
}

/** Comments and conversations about one component, in the order they came. */
function saidAbout(/** @type {import("./reviews.mjs").Entry[]} */ history, /** @type {string} */ view) {
  const comments = history.flatMap((entry) => (entry.type === "review" ? entry.comments.filter((c) => c.page === view).map((c) => ({ at: entry.at, text: `${c.text}${entry.verdict === "changes" ? "" : "  (said with the approval)"}` })) : []));
  const talks = threadsOf(history).filter((t) => t.page === view).flatMap((t) => t.messages.map((m) => ({ at: m.at, text: `${m.type === "answer" ? "  You answered" : "Question"}: ${m.text}` })));
  return [...comments, ...talks].sort((a, b) => a.at.localeCompare(b.at)).map((s) => s.text);
}

// What a project builds is not its source, and a test that mentions a component is not the component.
const NOT_SOURCE = /(^|\/)(build|dist|out|coverage|DerivedData|Pods|Carthage)\/|\.(test|spec|stories|story|samples|d)\.\w+$|Tests?\.swift$/;

const declares = (/** @type {string} */ file, /** @type {string} */ name) => new RegExp(`\\b(${file.endsWith(".swift") ? "struct|class" : "function|const|class"})\\s+${name}\\b`).test(fs.readFileSync(file, "utf8"));

/** Record that a component is in the project, after looking. @param {Workspace} ws @param {string} id @param {{ added: string, as?: string, file?: string }} options */
export async function recordAdded(ws, id, { added: name, as = name, file }) {
  const { info } = approved(ws, id);
  if (!info.components?.some((c) => c.name === name)) throw new UserError(`"${id}" has no new component "${name}". It has: ${info.components?.map((c) => c.name).join(", ")}.`);
  if (!/^[A-Za-z]\w*$/.test(as)) throw new UserError(`"${as}" is not the name of a component. --as is its name in the project's code.`);
  const swift = info.platform.startsWith("swiftui");
  const isCode = (/** @type {string} */ f) => (swift ? /\.swift$/ : /\.[cm]?[jt]sx?$/).test(f);
  const relative = (/** @type {string} */ f) => toPosix(path.relative(ws.project, f));
  let found;
  if (file) {
    found = path.resolve(ws.project, file);
    if (!fs.existsSync(found) || !isInside(ws.project, fs.realpathSync(found)) || isInside(ws.dir, fs.realpathSync(found))) throw new UserError(`${file} is no file of the project.`);
    if (!declares(found, as)) throw new UserError(`${file} does not declare "${as}".`);
  } else {
    const files = listFiles(ws.project).filter((f) => isCode(f) && !NOT_SOURCE.test(relative(f)) && declares(f, as));
    if (!files.length) throw new UserError(`No code of the project declares "${as}". Nothing was recorded. If it has another name there, say: handover ${id} --added ${name} --as <NameInTheProject>`);
    if (files.length > 1) throw new UserError(`"${as}" is declared in several files:\n${files.map((f) => `  ${relative(f)}`).join("\n")}\nSay which one it is: --file <path>`);
    [found] = files;
  }

  const runner = runnerFor(info.platform);
  const before = await runner.parametersOf(ws, info.system, componentPlace(ws, info, name).main ?? "", name);
  const after = await runner.parametersOf(ws, info.system, found, as);
  const parameters = before && after ? compareParameters(before, after) : undefined;
  // First look whether the project builds with it: what does not is not in the project yet.
  const system = listSystems(ws).find((s) => s.kind === "project" && s.platform === info.platform);
  let components;
  try {
    components = system && (await runner.findComponents(ws, system.id)).components;
  } catch (error) {
    if (error instanceof UserError) throw new UserError(`${error.message}\n"${name}" was not recorded. Fix this first, then run the command again.`);
    throw error;
  }
  const files = [path.join(ws.dir, "components.json")];
  saveAdded(ws, { name, prototype: id, hash: hashOf(ws, info, name), as, file: relative(found), ...(parameters ? { parameters } : {}), at: new Date().toISOString() });
  const lines = [`Recorded: "${name}" is in the project's code${as === name ? "" : ` as "${as}"`}, in ${relative(found)}. The page says where it is, also that it is not merged yet, and the approval stays as it is.`];
  if (!before || !after) lines.push("Its parameters could not be read, so nothing is said about whether they changed.");
  else if (parameters) lines.push(`Its parameters changed on the way: ${parameters}. The page says so too.`);

  // The approval was the user's yes, so `confirm` does not ask for it again.
  if (!system || !components) lines.push(`Prototypes cannot use it yet: this project's own components are not set up for ${info.platform}. Run: find --platform ${info.platform}`);
  else {
    const usable = components.find((c) => c.name === as || c.name === `${as}@${relative(/** @type {string} */ (found))}`);
    if (!usable) lines.push(`Prototypes cannot use it from there yet: "find ${system.id}" does not see it. ${swift ? "Only public components of a local Swift package can be used." : "Is it exported, and in one of the folders that find names?"}`);
    else if (usable.problem) lines.push(`Prototypes cannot use it from there: ${usable.problem}.`);
    else if (allowApproved(ws, system, usable.name)) {
      files.push(path.join(systemDir(ws, system.id), "choice.json"));
      lines.push(`Prototypes may use it from now on (system "${system.id}"). The approval was the user's yes, so do not ask again.`);
    }
    else lines.push(`The user has not chosen components of "${system.id}" yet. Run: find ${system.id}`);
  }
  lines.push(`Changed, for the same pull request: ${files.filter((f) => fs.existsSync(f)).map(relative).join(", ")}. If this project has its prototypes in the repository, the prototype and its review belong there, too: .prototypes/${id}, .prototypes/reviews/${id}.json`);
  return lines.join("\n");
}

/** What is different, in words, or undefined. Exported for the tests. */
export function compareParameters(/** @type {string[]} */ before, /** @type {string[]} */ after) {
  const read = (/** @type {string[]} */ list) => new Map(list.map((p) => [p.split(/\??:/)[0], p]));
  const [old, now] = [read(before), read(after)];
  const words = [
    ...[...old].filter(([name]) => !now.has(name)).map(([name]) => `${name} is gone`),
    ...[...now].filter(([name]) => !old.has(name)).map(([, text]) => `new: ${text}`),
    ...[...now].filter(([name, text]) => old.has(name) && old.get(name) !== text).map(([name, text]) => `${old.get(name)} is now ${text.slice(name.length).replace(/^\??: ?/, "")}${text.startsWith(`${name}?`) !== old.get(name)?.startsWith(`${name}?`) ? (text.startsWith(`${name}?`) ? " and optional" : " and required") : ""}`),
  ];
  return words.join(", ") || undefined;
}

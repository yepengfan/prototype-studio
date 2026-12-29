// Check of a SwiftUI prototype without starting a simulator. The compiler
// knows whether components and parameters exist; the rest is what it lets pass:
// made-up icons, drawn controls, and project components the user did not choose.
import fs from "node:fs";
import path from "node:path";
import { UserError, isInside, listFiles, prototypeDir, readSystem, systemDir, toPosix } from "../../lib/workspace.mjs";
import { askFirst, chosenNames, readChoice, changesSince, unconfirmed } from "../../lib/choices.mjs";
import { buildProblem, withBuild } from "./build.mjs";
import { packagesOf, readInventory, usablePackages } from "./packages.mjs";
import { appleSdk, symbolNames } from "./sdk.mjs";
import { codeOnly, lineAt } from "./source.mjs";
import { requireXcode } from "./tools.mjs";
import { TEMPLATE } from "./systems.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../index.mjs").Finding} Finding
 */

/** Drawing and gestures that usually mean a control was made by hand. */
/** @type {[RegExp, string][]} */
const HANDMADE = [
  [/\.onTapGesture\b|\bTapGesture\s*\(/, "A tap gesture is not a control. Use Button or NavigationLink; the walk only accepts real controls."],
  [/\bDragGesture\s*\(|\bLongPressGesture\s*\(|\.onLongPressGesture\b/, "A gesture that looks like a control should be one: Slider, Toggle, .swipeActions or .contextMenu."],
  [/\bCanvas\s*[({]/, "Canvas draws by hand. If this looks like a component, use the real one."],
  [/\bPath\s*(\(\s*\)\s*)?\{|\bUIBezierPath\b|\bCGMutablePath\b/, "Path draws by hand. If this looks like an icon or a component, use an SF Symbol or the real one."],
  [/\bUIViewRepresentable\b|\bUIViewControllerRepresentable\b/, "UIKit views are outside this design system. Use a SwiftUI component."],
  [/\b(Circle|Capsule|RoundedRectangle|Rectangle|UnevenRoundedRectangle)\s*\([^)]*\)\s*\.(fill|stroke|strokeBorder|foregroundStyle)\b/, "This shape is drawn by hand. If it looks like a button, switch, badge or progress bar, use the real component."],
];
const ICON = /\b(systemName|systemImage|systemSymbolName)\s*:\s*"((?:[^"\\]|\\.)*)"/g;

/** The Swift files of a prototype, split into the app and the walk. */
export function filesOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const dir = prototypeDir(ws, info.id);
  const walk = path.join(dir, "Walk.swift");
  const all = listFiles(dir).filter((file) => !toPosix(path.relative(dir, file)).startsWith("screens/"));
  if (!fs.existsSync(walk)) throw new UserError(`.prototypes/${info.id}/Walk.swift is missing. It taps through the flow from the first page to the last.`);
  // An asset catalog is a folder that counts as one file.
  const catalogs = new Set(all.flatMap((file) => /^(.*?\.xcassets)\//.exec(toPosix(file))?.[1] ?? []));
  return { dir, walk, code: all.filter((file) => file.endsWith(".swift") && file !== walk), catalogs: [...catalogs] };
}

/** What withBuild needs for a prototype. */
export async function contentOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const system = readSystem(ws, info.system);
  const { walk, code, catalogs } = filesOf(ws, info);
  const setup = path.join(systemDir(ws, system.id), system.setup ?? "Setup.swift");
  if (!fs.existsSync(setup)) throw new UserError(`${toPosix(path.relative(ws.project, setup))} is missing. It must hold "struct Setup<Content: View>: View".`);
  const runtime = path.join(TEMPLATE, "runtime");
  return {
    app: [path.join(runtime, "PrototypeApp.swift"), setup, ...code, ...catalogs],
    walk: [path.join(runtime, "PrototypeWalk.swift"), walk],
    packages: system.kind === "project" ? usablePackages(await packagesOf(ws, system)) : [],
    language: (info.locale ?? "en_US").replace(/_[A-Z]+$/, ""),
  };
}

/** @returns {Promise<import("../index.mjs").Findings>} */
export async function check(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  requireXcode();
  const system = readSystem(ws, info.system);
  if (unconfirmed(ws, system)) return { errors: [{ rule: "not-confirmed", message: askFirst(system.id) }], warnings: [] };
  const { dir, walk, code } = filesOf(ws, info);
  const [content, sdk, symbols] = await Promise.all([contentOf(ws, info), appleSdk(), symbolNames()]);

  /** @type {import("../index.mjs").Findings} */
  const findings = { errors: [], warnings: [] };
  const relative = (/** @type {string} */ file) => toPosix(path.relative(dir, file));
  const texts = new Map([...code, walk].map((file) => [file, fs.readFileSync(file, "utf8")]));

  for (const [file, text] of texts) {
    const plain = codeOnly(text);
    const at = (/** @type {number} */ index) => ({ file: relative(file), line: lineAt(text, index) });
    if (symbols)
      for (const match of text.matchAll(ICON))
        if (plain.slice(match.index, match.index + 6) === match[0].slice(0, 6) && !match[2].includes("\\(") && !symbols.has(match[2]))
          findings.errors.push({ ...at(match.index), rule: "unknown-icon", message: `There is no SF Symbol "${match[2]}".${alike(match[2], symbols)}` });
    if (file === walk) continue;
    for (const [pattern, message] of HANDMADE)
      for (const match of plain.matchAll(new RegExp(pattern, "g"))) findings.warnings.push({ ...at(match.index), rule: "handmade", message });
  }

  // Marks are cheap to compare here; the walk would only notice after a minute.
  const marks = [...texts].filter(([file]) => file !== walk).flatMap(([, text]) => [...text.matchAll(/\.prototypePage\(\s*("([^"\\]*)"|[^)]*)/g)].map((m) => m[2]));
  if (!marks.includes(/** @type {any} */ (undefined)))
    for (const page of info.pages) if (!marks.includes(page.id)) findings.errors.push({ rule: "pages", message: `prototype.json lists page "${page.id}", but no view has .prototypePage("${page.id}")` });

  for (const gap of info.missing) if (sdk.views.has(gap.name)) findings.errors.push({ rule: "not-missing", message: `prototype.json lists "${gap.name}" as missing, but Apple has it.` });

  await withBuild(ws, "prototype", info.id, content, async (build) => {
    const found = system.kind === "project" && fs.existsSync(build.products) && build.code !== null ? await ownComponents(build.products) : null;
    const names = found?.components ?? [];
    for (const { file, line, message } of build.errors) {
      const where = isInside(ws.dir, file) ? relative(file) : null;
      if (!where) throw new UserError(`The project's own package does not build, at ${toPosix(path.relative(ws.project, file))}:${line}: ${message}\nThis is the project's code, or it needs a newer iOS than the simulator has. Tell the user; do not change it for a prototype.`);
      const wanted = /cannot find (?:type )?'(\w+)' in scope/.exec(message)?.[1];
      const own = names.find((c) => c.name === wanted && c.impossible);
      findings.errors.push({ file: where, line, rule: "compiler", message: message + (own ? `. The project has it, but it cannot be used: ${own.problem}.` : wanted ? alike(wanted, [...sdk.views.keys(), ...names.filter((c) => !c.impossible).map((c) => c.name)]) : "") });
    }
    if (build.code !== 0 && !build.errors.length) throw new UserError(`The prototype does not build:\n${buildProblem(build.out)}`);
    if (!found) return;

    const chosen = chosenNames(ws, system);
    for (const [file, text] of texts) {
      if (file === walk) continue;
      const plain = codeOnly(text);
      for (const c of names) {
        const used = new RegExp(`(?<![\\w.])(?:\\w+\\.)?${c.name.replaceAll(".", "\\.")}\\b(?!\\s*:)`).exec(plain);
        if (!used) continue;
        const at = { file: relative(file), line: lineAt(text, used.index) };
        if (new RegExp(`\\b(struct|class|enum)\\s+${c.name}\\b`).test(plain)) findings.errors.push({ ...at, rule: "shadowed-component", message: `"${c.name}" is a component of the project. Use the real one, or give this another name.` });
        else if (chosen && !chosen.has(c.name) && !c.impossible) findings.errors.push({ ...at, rule: "not-chosen", message: `The user did not choose the project's "${c.name}" for prototypes. Use another component, or ask the user and run: confirm ${system.id} ${c.name}` });
      }
    }
    for (const gap of info.missing) if (chosen ? chosen.has(gap.name) : names.some((c) => c.name === gap.name && !c.problem)) findings.errors.push({ rule: "not-missing", message: `prototype.json lists "${gap.name}" as missing, but the project has it.` });
    const changes = changesSince(names, readChoice(ws, system.id), system.id);
    if (changes) findings.warnings.push({ rule: "project-components", message: changes });
  });
  return findings;

  async function ownComponents(/** @type {string} */ products) {
    return readInventory(products, path.join(ws.cache, info.id, "symbols"));
  }
}

/** Names that share the most with a wrong one. */
function alike(/** @type {string} */ wanted, /** @type {Iterable<string>} */ names) {
  const parts = (/** @type {string} */ name) => name.split(/[.]|(?<=[a-z0-9])(?=[A-Z])/).map((p) => p.toLowerCase()).filter(Boolean);
  const own = parts(wanted);
  const scored = [...names]
    .map((name) => {
      const theirs = parts(name);
      return { name, score: own.filter((p) => theirs.some((t) => t === p || (p.length > 3 && t.length > 3 && (t.startsWith(p) || p.startsWith(t))))).length / Math.max(own.length, theirs.length) };
    })
    .filter((s) => s.score >= 0.34)
    .sort((a, b) => b.score - a.score || a.name.length - b.name.length)
    .slice(0, 5);
  return scored.length ? `. Similar real ones: ${scored.map((s) => s.name).join(", ")}.` : "";
}

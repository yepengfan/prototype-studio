// What a new component of a SwiftUI prototype has to be, so that the project can take
// it over: on its own, with its data from outside, and with Apple's colours, type and roles.
import fs from "node:fs";
import path from "node:path";
import { addedOf, componentPlace, hashOf, isHere, nameClashes, readAdded } from "../../lib/components.mjs";
import { isInside, prototypeDir, toPosix } from "../../lib/workspace.mjs";
import { arch, compileErrors } from "./build.mjs";
import { targetOf } from "./platforms.mjs";
import { codeOnly, lineAt, parametersIn, viewsIn } from "./source.mjs";
import { must, run } from "./tools.mjs";
import { TEMPLATE } from "./systems.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../index.mjs").Finding} Finding
 * @typedef {{ name: string, closest: string | null, dir: string, main: string, samples: string, files: string[], there: boolean }} Own  `there`: the project has it by now.
 */

const RULE = "new-component";

/** The new components with their files. Only after placeProblems found nothing. @returns {Own[]} */
export function ownComponents(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const inProject = readAdded(ws);
  return (info.components ?? []).map(({ name, closest }) => {
    const { dir, main = "", samples = "", files } = componentPlace(ws, info, name);
    const entry = addedOf(inProject, name, hashOf(ws, info, name));
    return { name, closest, dir, main, samples, files: files.filter((f) => f.endsWith(".swift")), there: Boolean(entry && isHere(ws, entry)) };
  });
}

/** Names the samples for the skill's own code, which has to call them. */
export const samplesList = (/** @type {{ name: string }[]} */ own) => `import SwiftUI

enum NewComponents {
    @ViewBuilder static func samples(of name: String) -> some View {
        switch name {
${own.map(({ name }) => `        case "${name}": ${name}Samples()\n`).join("")}        default: EmptyView()
        }
    }
}
`;

/** A tap or a drag says nothing to VoiceOver by itself. Any of these in the same file gives it a role or another way. */
const ROLE = /\.accessibility(AddTraits|Action|Actions|AdjustableAction|Representation|RemoveTraits|ZoomAction|ScrollAction|Children)\b/;
const TAP = /\.onTapGesture\b|\b(?:Spatial)?TapGesture\s*\(|\bLongPressGesture\s*\(|\.onLongPressGesture\b|\bDragGesture\s*\(/g;
/** @type {[RegExp, string][]} */
const FIXED = [
  [/\b(?:Color|UIColor|NSColor|CGColor)\s*\(\s*(?:\.\w+\s*,\s*)?(?:(?:srgb|display|calibrated|device)?[rR]ed|hue|hex|white)\s*:/g, "This colour is fixed, so it looks the same in dark mode and in every other look. Use a system colour such as .primary, .secondary or .tint, or take the colour as a parameter."],
  [/#colorLiteral\b/g, "This colour is fixed. Use a system colour, or take the colour as a parameter."],
  [/\.system\s*\(\s*size\s*:\s*[\d.]+|\bFont\.custom\s*\([^)]*\bfixedSize\s*:/g, "This text has a fixed size, so it does not follow the user's text size. Use a text style such as .body or .caption."],
];

/**
 * What can be read from the files. `texts` has all Swift files of the prototype except the walk.
 * @param {{ info: Prototype, dir: string, own: Own[], texts: Map<string, string> }} prototype
 * @returns {Finding[]}
 */
export function readProblems({ info, dir, own, texts }) {
  /** @type {Finding[]} */
  const errors = [];
  const relative = (/** @type {string} */ file) => toPosix(path.relative(dir, file));
  const say = (/** @type {string} */ file, /** @type {number} */ line, /** @type {string} */ message) => errors.push({ file: relative(file), line, rule: RULE, message });
  const plain = new Map([...texts].map(([file, text]) => [file, codeOnly(text)]));

  for (const { name, main, samples, files, dir: folder } of own) {
    const text = fs.readFileSync(main, "utf8");
    if (!viewsIn(main).includes(name)) say(main, 1, `This file must declare the new component by its name: struct ${name}: View.`);
    else if (!parametersIn(text, name)?.length) say(main, 1, `"${name}" takes no parameters, so it always shows the same. Its data, and what happens on a click, come from outside.`);
    const sheet = codeOnly(fs.readFileSync(samples, "utf8"));
    if (!viewsIn(samples).includes(`${name}Samples`)) say(samples, 1, `This file must declare: struct ${name}Samples: View.`);
    else if (parametersIn(fs.readFileSync(samples, "utf8"), `${name}Samples`)?.some((p) => !/^\w+\?/.test(p))) say(samples, 1, `"${name}Samples" must need no parameters: the samples have invented data of their own.`);
    const count = [...sheet.matchAll(/(?<![\w.])Sample\s*\(/g)].length;
    if (count < 2) say(samples, 1, `The samples of "${name}" show ${count ? "one case" : "nothing"}. Show it at least as it usually is and at its limits, each in Sample("...") { ... }: empty, full, long text.`);

    for (const file of files) {
      const code = plain.get(file) ?? "";
      for (const [pattern, message] of FIXED) for (const match of code.matchAll(pattern)) say(file, lineAt(code, match.index), message);
      if (!ROLE.test(code)) for (const match of code.matchAll(TAP)) say(file, lineAt(code, match.index), "VoiceOver cannot use a gesture. Use a real control such as Button, or give the same way another form in this file: .accessibilityAddTraits(.isButton) with a label, .accessibilityAction(named:) or .accessibilityAdjustableAction.");
    }

    // ---- Used, and marked where it is used ----
    const use = new RegExp(`(?<![\\w.])${name}\\s*(?:<[^>\\n]*>\\s*)?[({]`, "g");
    const outside = [...plain].filter(([file]) => !isInside(folder, file));
    const users = outside.filter(([file]) => !own.some((o) => isInside(o.dir, file)));
    const inside = outside.filter(([file]) => own.some((o) => isInside(o.dir, file) && file !== o.samples));
    const uses = users.flatMap(([file, code]) => [...code.matchAll(use)].map((m) => ({ file, line: lineAt(code, m.index) })));
    // Strings are blanked out in the plain text, so the name is read from the real one.
    const marks = users.flatMap(([file]) => [...(texts.get(file) ?? "").matchAll(new RegExp(`\\.newComponent\\(\\s*"${name}"\\s*\\)`, "g"))]).length;
    if (!uses.length && !inside.some(([, code]) => use.test(code))) errors.push({ rule: RULE, message: `"${name}" is declared as a new component, but no page uses it. Use it, or remove it with its folder.` });
    else if (uses.length > marks) say(uses[0].file, uses[0].line, `Say where the new component shows: ${name}(...).newComponent("${name}"). ${uses.length > 1 ? `It is used ${uses.length} times and marked ${marks === 1 ? "once" : `${marks} times`}. ` : ""}The page lists for the user where it is used.`);
  }
  const declared = new Set(own.map((o) => o.name));
  for (const [file, text] of texts)
    for (const match of text.matchAll(/\.newComponent\(\s*"([^"\\]*)"/g))
      if (!declared.has(match[1])) say(file, lineAt(text, match.index), `prototype.json declares no new component "${match[1]}".`);
  if (info.components?.length) for (const gap of info.missing) if (declared.has(gap.name)) errors.push({ rule: RULE, message: `"${gap.name}" is a new component, so it is not missing. Remove it from "missing".` });
  return errors;
}

/** How the new components stand to what exists. @param {{ ws: Workspace, info: Prototype, own: Own[], apple: Set<string>, project: Set<string>, suggest: (name: string) => string }} known @returns {import("../index.mjs").Findings} */
export function nameProblems({ ws, info, own, apple, project, suggest }) {
  /** @type {import("../index.mjs").Findings} */
  const findings = { errors: [], warnings: [] };
  const error = (/** @type {string} */ message) => findings.errors.push({ rule: RULE, message });
  for (const { name, closest, there } of own) {
    if (apple.has(name)) error(`"${name}" is declared as a new component, but Apple has one with this name. Use that, or give yours another name.`);
    else if (project.has(name) && !there) error(`"${name}" is declared as a new component, but the project has one with this name. Use that, or give yours another name.`);
    if (there) findings.warnings.push({ rule: RULE, message: `"${name}" is in the project's code by now. Leave this prototype as it is while its approval counts. When it changes anyway, use the project's component and remove this one.` });
    if (closest && !apple.has(closest) && !project.has(closest)) error(`"closest" of "${name}" names "${closest}", which neither Apple nor the project has${suggest(closest) || "."} Write null if nothing comes close.`);
  }
  for (const message of nameClashes(ws, info)) findings.warnings.push({ rule: RULE, message });
  return findings;
}

/**
 * Compiles the folders of the new components without the rest of the prototype: what they still
 * need from it would be missing in the project.
 * @param {Workspace} ws @param {Prototype} info @param {Own[]} own @param {string} products  Where the project's packages are, built.
 * @returns {Promise<Finding[]>}
 */
export async function aloneProblems(ws, info, own, products) {
  const target = targetOf(info.platform);
  const [sdk, version] = [(await must("xcrun", ["--sdk", target.sdk, "--show-sdk-path"])).trim(), await target.version()];
  const { code, out } = await run("xcrun", ["--sdk", target.sdk, "swiftc", "-typecheck", "-parse-as-library", "-swift-version", "5", "-default-isolation", "MainActor", "-sdk", sdk, "-target", target.triple(arch, version), "-module-cache-path", path.join(ws.cache, "alone"), "-I", products, "-F", products, "-module-name", "Alone", ...own.flatMap((o) => o.files)], { timeout: 300_000 });
  if (code === 0) return [];
  const dir = prototypeDir(ws, info.id);
  const errors = compileErrors(out).filter((e) => isInside(dir, e.file));
  const at = (/** @type {string} */ file) => own.find((o) => isInside(o.dir, file))?.name ?? "";
  const lost = (/** @type {string} */ message) => (/'(Prototype|newComponent|prototypePage|Sample)'/.test(message) ? "that belongs to the prototype and not to the project" : "only its own folder goes to the project");
  // The prototype as a whole builds, so whatever is wrong here is wrong because of what is not there.
  if (errors.length) return errors.map(({ file, line, message }) => ({ file: toPosix(path.relative(dir, file)), line, rule: RULE, message: `"${at(file)}" does not build without the rest of the prototype: ${message}. Remember that ${lost(message)}: pass data and actions as parameters, and keep types and helpers in that folder.` }));
  return [{ rule: RULE, message: `The new components do not build without the rest of the prototype:\n${out.trim().slice(0, 1500)}` }];
}

/** The skill's own files for a prototype with new components. */
export const SAMPLES = path.join(TEMPLATE, "components", "Samples.swift");

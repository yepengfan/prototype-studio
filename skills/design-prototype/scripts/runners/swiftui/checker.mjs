// Check of a SwiftUI prototype without starting a simulator. The compiler
// knows whether components and parameters exist; the rest is what it lets pass:
// made-up icons, drawn controls, and project components the user did not choose.
import fs from "node:fs";
import path from "node:path";
import { UserError, isInside, listFiles, prototypeDir, readSystem, systemDir, toPosix } from "../../lib/workspace.mjs";
import { askFirst, chosenNames, readChoice, changesSince, unconfirmed } from "../../lib/choices.mjs";
import { NEW_COMPONENT, placeProblems } from "../../lib/components.mjs";
import { buildProblem, withBuild } from "./build.mjs";
import { SAMPLES, aloneProblems, nameProblems, ownComponents, readProblems, samplesList } from "./new-components.mjs";
import { packagesFor, readInventory, tryPackages, usablePackages } from "./packages.mjs";
import { isMac, targetOf } from "./platforms.mjs";
import { appleSdk, symbolNames } from "./sdk.mjs";
import { writeIfChanged } from "./project.mjs";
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
  [/(?:\.onTapGesture\b|\bTapGesture\b(?=\s*\())(?!\s*\(\s*count\s*:\s*2\b)/, "A tap gesture is not a control. Use Button or NavigationLink; the walk only accepts real controls."],
  // A long press that begins a drag belongs to the drag.
  [/\bLongPressGesture\s*\([^)]*\)(?!\s*\.sequenced\s*\(\s*before\s*:\s*DragGesture\b)|\.onLongPressGesture\b/, "A gesture that looks like a control should be one: Slider, Toggle, .swipeActions or .contextMenu."],
  [/\bDragGesture\s*\(\s*minimumDistance\s*:\s*0(?:\.0*)?\s*[,)]/, "A drag gesture that begins without a movement acts like a button or a slider. Use the real one; to move something, leave out minimumDistance: 0."],
  [/\bCanvas\s*[({]/, "Canvas draws by hand. If this looks like a component, use the real one."],
  [/\bPath\s*(\(\s*\)\s*)?\{|\b(?:UI|NS)BezierPath\b|\bCGMutablePath\b/, "Path draws by hand. If this looks like an icon or a component, use an SF Symbol or the real one."],
  [/\bUIViewRepresentable\b|\bUIViewControllerRepresentable\b/, "UIKit views are outside this design system. Use a SwiftUI component."],
  [/\bNSViewRepresentable\b|\bNSViewControllerRepresentable\b/, "AppKit views are outside this design system. Use a SwiftUI component."],
  [/\b(Circle|Capsule|RoundedRectangle|Rectangle|UnevenRoundedRectangle)\s*\([^)]*\)\s*\.(fill|stroke|strokeBorder|foregroundStyle)\b/, "This shape is drawn by hand. If it looks like a button, switch, badge or progress bar, use the real component."],
];
/** Moving something is what a drag gesture is for, and the walk proves that it does. Without that it may be a drawn control. */
/** @type {[RegExp, string]} */
const UNDRAGGED = [/\bDragGesture\s*\(/, "Nothing in Walk.swift drags this. If it moves something, use walk.drag there. If it looks like a control, use the real one: Slider, Toggle or .swipeActions."];
/** The same for a double click, which no control of Apple's stands for outside a list. */
/** @type {[RegExp, string]} */
const UNCLICKED = [/\b(?:onTapGesture|TapGesture)\s*\(\s*count\s*:\s*2\b/, "Nothing in Walk.swift double-clicks this. On the Mac, use walk.doubleClick there. Elsewhere use a Button."];
/** What to look for, given what the walk does. Exported for the tests. @returns {[RegExp, string][]} */
export const handmade = (/** @type {string} */ walk) => {
  const does = (/** @type {string} */ action) => new RegExp(`\\.${action}\\s*\\(`).test(codeOnly(walk));
  return [...HANDMADE, ...(does("drag") ? [] : [UNDRAGGED]), ...(does("doubleClick") ? [] : [UNCLICKED])];
};
/** What a Mac walk must never run, because it would show on the user's screen. */
/** @type {[RegExp, string][]} */
const VISIBLE = [
  [/\bMenuBarExtra\b|\bNSStatusBar\b/, "A menu bar item would appear in the user's own menu bar during every check. Show its content as a page or a popover, and list the menu bar item as missing."],
  [/\bimmersiveSpace\b|\bNSDockTile\b|\.dockTile\b/, "This changes the user's own desktop during every check. Leave it out."],
  [/\bNS(PrintPanel|PageLayout)\b/, "The print panel belongs to macOS, and makes it look for printers. End the path one step earlier."],
];
/** What makes macOS ask the user for a permission. A walk is fenced off from it, so it would only show its failed look. */
/** @type {[RegExp, string][]} */
const ASKING = [
  [/\bimport\s+(Network|MultipeerConnectivity)\b|\bNW(Browser|Connection|Listener)\b|\bNetService(Browser)?\b|\bURLSession\b|\bAsyncImage\b/, "A walk has no network, so this would show its failed look; on the user's Mac it could make macOS ask for a permission. Put the data or the picture into the prototype."],
  [/\bUNUserNotificationCenter\b|\bCLLocation(Manager|Update)\b|\bEKEventStore\b|\bCNContactStore\b|\bPHPhotoLibrary\b|\bAVCaptureDevice\b|\bSFSpeechRecognizer\b|\bCBCentralManager\b/, "This makes macOS ask the user for a permission. Show what the user would see with invented content instead."],
];
/** Checks that do not work in a walk: on iPhone it is an XCTest, on the Mac no test at all. */
const SWIFT_TESTING = /\bimport\s+Testing\b|#(?:expect|require)\b/g;
const TESTING = /\bimport\s+(?:XCTest|Testing)\b|\bXCT(?:Assert\w*|Fail|Unwrap|ExpectFailure)\b|#(?:expect|require)\b/g;
const ICON = /\b(systemName|systemImage|systemSymbolName)\s*:\s*"((?:[^"\\]|\\.)*)"/g;

/** The Swift files of a prototype, split into the app and the walk. */
export function filesOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const dir = prototypeDir(ws, info.id);
  const walk = path.join(dir, "Walk.swift");
  const all = listFiles(dir).filter((file) => !toPosix(path.relative(dir, file)).startsWith("screens/"));
  if (!fs.existsSync(walk)) throw new UserError(`.prototypes/${info.id}/Walk.swift is missing. It ${isMac(info.platform) ? "clicks" : "taps"} through the flow from the first page to the last.`);
  // An asset catalog is a folder that counts as one file.
  const catalogs = new Set(all.flatMap((file) => /^(.*?\.xcassets)\//.exec(toPosix(file))?.[1] ?? []));
  return { dir, walk, all, code: all.filter((file) => file.endsWith(".swift") && file !== walk), catalogs: [...catalogs] };
}

/**
 * Which optional parts a Mac prototype has. A prototype from before Menus.swift can have a type of
 * that name, or put its commands on a window itself. Then they must not come twice. Exported for the tests.
 */
export function conditionsOf(/** @type {string[]} */ texts) {
  const has = (/** @type {RegExp} */ pattern) => texts.some((text) => pattern.test(text));
  return [...(has(/\bstruct Windows\s*:/) ? ["PROTOTYPE_WINDOWS"] : []), ...(has(/\bstruct Menus\s*:[^{]*\bCommands\b/) && !has(/\bMenus\s*\(/) ? ["PROTOTYPE_MENUS"] : [])];
}

/** What withBuild needs for a prototype. */
export async function contentOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const system = readSystem(ws, info.system);
  const { dir, walk, all, code, catalogs } = filesOf(ws, info);
  const setup = path.join(systemDir(ws, system.id), system.setup ?? "Setup.swift");
  if (!fs.existsSync(setup)) throw new UserError(`${toPosix(path.relative(ws.project, setup))} is missing. It must hold "struct Setup<Content: View>: View".`);
  const runtime = path.join(TEMPLATE, "runtime");
  const mac = isMac(info.platform);
  // Only where there are new components: an older prototype may have types of the same names.
  const list = path.join(ws.cache, info.id, "NewComponents.swift");
  if (info.components?.length) writeIfChanged(list, samplesList(info.components));
  const extra = info.components?.length ? [SAMPLES, list] : [];
  return {
    platform: info.platform,
    // A Mac app walks itself, so its walk is part of it.
    app: mac ? [path.join(runtime, "Prototype.swift"), ...listFiles(path.join(TEMPLATE, "mac")), ...extra, setup, ...code, walk, ...catalogs] : [path.join(runtime, "PrototypeApp.swift"), path.join(runtime, "Prototype.swift"), ...extra, setup, ...code, ...catalogs],
    walk: mac ? [] : [path.join(runtime, "PrototypeWalk.swift"), walk],
    conditions: [...(mac ? conditionsOf(code.map((file) => codeOnly(fs.readFileSync(file, "utf8")))) : []), ...(extra.length ? ["PROTOTYPE_COMPONENTS"] : [])],
    /** What was written for this prototype, without the skill's part. */
    own: [setup, ...all.filter((file) => file !== path.join(dir, "prototype.json"))],
    packages: system.kind === "project" ? usablePackages(await packagesFor(ws, system)) : [],
    language: (info.locale ?? "en_US").replace(/_[A-Z]+$/, ""),
  };
}

/** @returns {Promise<import("../index.mjs").Findings>} */
export async function check(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, tried = false) {
  const mac = isMac(info.platform);
  requireXcode(info.platform);
  const system = readSystem(ws, info.system);
  if (unconfirmed(ws, system)) return { errors: [{ rule: "not-confirmed", message: askFirst(system.id) }], warnings: [] };
  const { dir, walk, code } = filesOf(ws, info);
  const incomplete = placeProblems(ws, info);
  if (incomplete.length) return { errors: incomplete.map((message) => ({ rule: "new-component", message })), warnings: [] };
  const own = ownComponents(ws, info);
  const [content, sdk, symbols] = await Promise.all([contentOf(ws, info), appleSdk(info.platform), symbolNames(info.platform)]);

  const packages = system.kind === "project" ? await packagesFor(ws, system) : [];

  /** @type {import("../index.mjs").Findings} */
  const findings = { errors: [], warnings: [] };
  for (const size of info.sizes ?? []) {
    const problem = await targetOf(info.platform).refuses(size);
    if (problem) findings.errors.push({ rule: "sizes", message: problem });
  }
  const relative = (/** @type {string} */ file) => toPosix(path.relative(dir, file));
  const texts = new Map([...code, walk].map((file) => [file, fs.readFileSync(file, "utf8")]));

  const drawn = handmade(texts.get(walk) ?? "");
  for (const [file, text] of texts) {
    const plain = codeOnly(text);
    const at = (/** @type {number} */ index) => ({ file: relative(file), line: lineAt(text, index) });
    if (symbols)
      for (const match of text.matchAll(ICON))
        if (plain.slice(match.index, match.index + 6) === match[0].slice(0, 6) && !match[2].includes("\\(") && !symbols.has(match[2]))
          findings.errors.push({ ...at(match.index), rule: "unknown-icon", message: `There is no SF Symbol "${match[2]}".${alike(match[2], symbols)}` });
    if (file === walk) {
      for (const match of plain.matchAll(mac ? TESTING : SWIFT_TESTING)) findings.errors.push({ ...at(match.index), rule: "walk", message: mac ? 'A Mac walk runs inside the app, not as a test, so XCTest and Swift Testing do not work there. Write try walk.see("text") or try walk.gone("text").' : "An iPhone walk is an XCTest, where Swift Testing is not reliable. Write XCTAssertTrue(...) or another XCTAssert." });
      if (mac && !/\bnonisolated\s+func\s+walk\b/.test(plain)) findings.errors.push({ file: relative(file), line: 1, rule: "walk", message: "Walk.swift must hold: nonisolated func walk(_ walk: Walk) throws { ... }" });
      continue;
    }
    if (mac)
      for (const [pattern, message] of [...VISIBLE, ...ASKING])
        for (const match of plain.matchAll(new RegExp(pattern, "g"))) findings.errors.push({ ...at(match.index), rule: "not-in-a-walk", message });
    // Drawing is what a new component is for. What it must have instead is in new-components.mjs.
    if (own.some((c) => isInside(c.dir, file))) continue;
    for (const [pattern, message] of drawn)
      for (const match of plain.matchAll(new RegExp(pattern, "g"))) findings.warnings.push({ ...at(match.index), rule: "handmade", message: `${message} ${NEW_COMPONENT}` });
  }
  if (own.length) findings.errors.push(...readProblems({ info, dir, own, texts: new Map([...texts].filter(([file]) => file !== walk)) }));

  // Marks are cheap to compare here; the walk would only notice after a minute.
  const marks = [...texts].filter(([file]) => file !== walk).flatMap(([, text]) => [...text.matchAll(/\.prototypePage\(\s*("([^"\\]*)"|[^)]*)/g)].map((m) => m[2]));
  if (!marks.includes(/** @type {any} */ (undefined)))
    for (const page of info.pages) if (!marks.includes(page.id)) findings.errors.push({ rule: "pages", message: `prototype.json lists page "${page.id}", but no view has .prototypePage("${page.id}")` });

  for (const gap of info.missing) if (sdk.views.has(gap.name)) findings.errors.push({ rule: "not-missing", message: `prototype.json lists "${gap.name}" as missing, but Apple has it.` });

  // Nothing of it may run, so it need not be built.
  if (mac && findings.errors.some((e) => e.rule === "walk" || e.rule === "not-in-a-walk")) return findings;

  let again = false;
  await withBuild(ws, "prototype", info.id, content, async (build) => {
    // A package of the project may work on iPhone only. Find out which, and go on without it.
    if (mac && !tried && system.kind === "project" && build.code !== 0 && build.errors.every((e) => !isInside(dir, e.file)) && !build.errors.some((e) => isInside(TEMPLATE, e.file))) return void (again = true);
    const found = system.kind === "project" && fs.existsSync(build.products) && build.code !== null ? await readInventory(build.products, path.join(ws.cache, info.id, "symbols"), info.platform) : null;
    const names = found?.components ?? [];
    for (const { file, line, message } of build.errors) {
      const where = isInside(ws.dir, file) ? relative(file) : null;
      if (isInside(TEMPLATE, file)) throw new UserError(`The prototype does not fit the skill's own code (${path.basename(file)}:${line}): ${message}\nCheck that it has "struct Flow: View", that Windows.swift, if it exists, has "struct Windows: Scene", that Menus.swift, if it exists, has "struct Menus: Commands", and that no type of it is called ${mac ? "Walk, Desk, Fence, Pictures, Node, Area, Keys or Prototype" : "Prototype"}${own.length ? ", and with new components also not Sample, SampleSheet or NewComponents" : ""}.`);
      if (!where) throw new UserError(`The project's own package does not build, at ${toPosix(path.relative(ws.project, file))}:${line}: ${message}\nThis is the project's code, or it needs a newer ${mac ? "macOS than this Mac" : "iOS than the simulator"} has. Tell the user; do not change it for a prototype.`);
      const wanted = /cannot find (?:type )?'(\w+)' in scope/.exec(message)?.[1];
      const theirs = names.find((c) => c.name === wanted && c.impossible);
      findings.errors.push({ file: where, line, rule: "compiler", message: message + (unusable(message) || (theirs ? `. The project has it, but it cannot be used: ${theirs.problem}.` : wanted ? alike(wanted, [...sdk.views.keys(), ...names.filter((c) => !c.impossible).map((c) => c.name)]) : "")) });
    }
    if (build.code !== 0 && !build.errors.length) throw new UserError(`The prototype does not build:\n${buildProblem(build.out)}`);
    if (own.length) {
      const project = new Set(names.filter((c) => !c.impossible).map((c) => c.name));
      const { errors, warnings } = nameProblems({ ws, info, own, apple: new Set(sdk.views.keys()), project, suggest: (name) => alike(name, [...sdk.views.keys(), ...project]) });
      findings.errors.push(...errors);
      findings.warnings.push(...warnings);
      if (build.code === 0) findings.errors.push(...(await aloneProblems(ws, info, own, build.products)));
    }
    if (!found) return;

    const chosen = chosenNames(ws, system);
    for (const [file, text] of texts) {
      if (file === walk) continue;
      const plain = codeOnly(text);
      for (const c of names) {
        const used = new RegExp(`(?<![\\w.])(?:\\w+\\.)?${c.name.replaceAll(".", "\\.")}\\b(?!\\s*:)`).exec(plain);
        if (!used) continue;
        const at = { file: relative(file), line: lineAt(text, used.index) };
        if (own.some((o) => o.name === c.name)) continue;
        if (new RegExp(`\\b(struct|class|enum)\\s+${c.name}\\b`).test(plain)) findings.errors.push({ ...at, rule: "shadowed-component", message: `"${c.name}" is a component of the project. Use the real one, or give this another name.` });
        else if (chosen && !chosen.has(c.name) && !c.impossible) findings.errors.push({ ...at, rule: "not-chosen", message: `The user did not choose the project's "${c.name}" for prototypes. Use another component, or ask the user and run: confirm ${system.id} ${c.name}` });
      }
    }
    for (const gap of info.missing) if (chosen ? chosen.has(gap.name) : names.some((c) => c.name === gap.name && !c.problem)) findings.errors.push({ rule: "not-missing", message: `prototype.json lists "${gap.name}" as missing, but the project has it.` });
    const changes = changesSince(names, readChoice(ws, system.id), system.id);
    if (changes) findings.warnings.push({ rule: "project-components", message: changes });
  });
  if (again) {
    await tryPackages(ws, system);
    return check(ws, info, true);
  }
  return findings;

  /** An import that fails because its package was left out: say why it was. */
  function unusable(/** @type {string} */ message) {
    const module = /(?:no such module|Unable to resolve module dependency:) '(\w+)'/.exec(message)?.[1];
    const left = module && packages.find((p) => p.problem && (p.name === module || p.products.includes(module) || p.sources.some((s) => path.basename(s) === module)));
    if (left) return `. The project has the package ${left.name}, but it cannot be used here: ${left.problem}.`;
    return mac && module === "UIKit" ? ". UIKit exists on iPhone only. Use SwiftUI, which has the same on both." : "";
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

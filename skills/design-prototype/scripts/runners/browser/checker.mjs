// Static check of a prototype against the design system's real exports.
// Errors are things that are certainly wrong; warnings are likely lookalikes.
import fs from "node:fs";
import path from "node:path";
import { NEW_COMPONENT, addedOf, componentPlace, hashOf, isHere, nameClashes, placeProblems, readAdded } from "../../lib/components.mjs";
import { isInside, listFiles, prototypeDir, readSystem, toPosix } from "../../lib/workspace.mjs";
import { changesInProject } from "./find.mjs";
import { collectComponents, createProgram, propsOf } from "./inventory.mjs";
import { askFirst, chosenNames, unconfirmed } from "../../lib/choices.mjs";
import { aliases, allowed, matchPattern } from "./resolve.mjs";
import { loadTools } from "./tooling.mjs";

/**
 * @typedef {import("typescript")} TS
 * @typedef {import("typescript").Node} Node
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../index.mjs").Finding} Finding
 */

// Raw element or React Native primitive -> the design system components that should be used instead.
/** @type {Record<string, string[]>} */
const HTML = {
  button: ["Button", "IconButton"],
  input: ["Input", "TextInput", "TextField", "InputBase"],
  textarea: ["Textarea", "TextArea", "TextField"],
  select: ["Select", "NativeSelect"],
  dialog: ["Dialog", "Modal"],
  table: ["Table", "DataTable"],
  progress: ["Progress", "ProgressBar", "LinearProgress"],
  label: ["Label", "FieldLabel", "FormLabel", "InputLabel"],
  hr: ["Separator", "Divider"],
  a: ["Link", "Anchor"],
  details: ["Accordion", "Collapsible"],
  kbd: ["Kbd"],
};
/** @type {Record<string, string[]>} */
const INPUT_TYPES = { checkbox: ["Checkbox", "Switch"], radio: ["Radio", "RadioGroup", "RadioButton"], range: ["Slider"], button: HTML.button, submit: HTML.button };
/** @type {Record<string, string[]>} */
const ROLES = {
  button: HTML.button,
  textbox: HTML.input,
  dialog: HTML.dialog,
  alertdialog: ["AlertDialog", "Dialog", "Modal"],
  checkbox: ["Checkbox"],
  switch: ["Switch", "Toggle"],
  radio: INPUT_TYPES.radio,
  slider: ["Slider"],
  progressbar: HTML.progress,
  tab: ["Tabs", "Tab", "SegmentedButtons", "BottomNavigation"],
  tablist: ["Tabs", "SegmentedButtons", "BottomNavigation"],
  menu: ["DropdownMenu", "Menu"],
  menuitem: ["DropdownMenu", "Menu"],
  listbox: ["Select", "Combobox", "Menu"],
  combobox: ["Combobox", "Select", "Autocomplete"],
  tooltip: ["Tooltip"],
  alert: ["Alert", "Banner", "Snackbar"],
  table: HTML.table,
};
/** @type {Record<string, string[]>} */
const NATIVE = {
  Button: HTML.button,
  Text: ["Text", "Typography"],
  TextInput: HTML.input,
  Switch: ["Switch"],
  Modal: HTML.dialog,
  ActivityIndicator: ["ActivityIndicator", "Spinner"],
  Pressable: ["TouchableRipple", "Pressable", "Button"],
  TouchableOpacity: ["TouchableRipple", "Pressable", "Button"],
  TouchableHighlight: ["TouchableRipple", "Pressable", "Button"],
  TouchableWithoutFeedback: ["TouchableRipple", "Pressable", "Button"],
  TouchableNativeFeedback: ["TouchableRipple", "Pressable", "Button"],
};
const CLICK = /^on(Click|DoubleClick|PointerDown|MouseDown|KeyDown)$/;

/** @returns {Promise<import("../index.mjs").Findings>} */
export async function check(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const system = readSystem(ws, info.system);
  if (unconfirmed(ws, system)) return { errors: [{ rule: "not-confirmed", message: askFirst(system.id) }], warnings: [] };
  const incomplete = placeProblems(ws, info);
  if (incomplete.length) return { errors: incomplete.map((message) => ({ rule: "new-component", message })), warnings: [] };
  const { typescript: ts } = await loadTools(ws);
  const allow = allowed(ws, system);
  const dir = fs.realpathSync(prototypeDir(ws, info.id));
  const files = listFiles(dir).filter((file) => /\.[cm]?[jt]sx?$/.test(file) && path.relative(dir, file) !== "walk.mjs");
  const built = createProgram(ts, ws, system, files);
  const { program, options, host } = built;
  const checker = program.getTypeChecker();
  const paths = aliases(ws, system);
  const all = collectComponents(ts, built, paths);
  const chosen = chosenNames(ws, system);
  const refused = new Map(all.filter((c) => c.own && chosen && !chosen.has(c.key)).map((c) => [c.symbol, c.key]));
  const components = all.filter((c) => !refused.has(c.symbol));
  // Compound parts count under both spellings: Card.Title and CardTitle.
  const names = new Set(components.flatMap((c) => [c.name.replace(" (default)", ""), ...c.members.map((m) => `${c.name}.${m}`)]));

  /** @type {import("../index.mjs").Findings} */
  const findings = { errors: [], warnings: [] };
  const reported = new Set();
  const report = (/** @type {"errors" | "warnings"} */ level, /** @type {Node | null} */ node, /** @type {string} */ rule, /** @type {string} */ message) => {
    const source = node?.getSourceFile();
    const line = source && node ? source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 : undefined;
    const file = source ? toPosix(path.relative(dir, fs.realpathSync(source.fileName))) : undefined;
    const key = `${file}:${line}:${rule}:${message}`;
    if (reported.has(key)) return;
    reported.add(key);
    if (level === "errors" && file) reported.add(`${file}:${line}`);
    findings[level].push({ ...(file ? { file, line } : {}), rule, message });
  };

  // ---- New components: what this prototype adds to the design system ----
  const inProject = readAdded(ws);
  const added = (info.components ?? []).map((component) => {
    const place = componentPlace(ws, info, component.name);
    const entry = addedOf(inProject, component.name, hashOf(ws, info, component.name));
    return { ...component, ...place, dir: fs.realpathSync(place.dir), used: false, inside: new Set(), there: Boolean(entry && isHere(ws, entry)) };
  });
  const isSamples = (/** @type {string} */ file) => added.some((c) => c.samples && fs.realpathSync(c.samples) === file);
  /** The new component a file belongs to. Its samples do not count: they are written for it, and stay here. */
  const partOf = (/** @type {string} */ file) => (isSamples(file) ? undefined : added.find((c) => isInside(c.dir, file)));

  const declaredMissing = info.missing.map((gap) => gap.name.toLowerCase().replace(/[^a-z]/g, ""));
  /** A raw element is only fine when the system has no equivalent and the gap is declared. */
  const handmade = (/** @type {Node} */ node, /** @type {string} */ what, /** @type {string[]} */ equivalents) => {
    const available = equivalents.filter((name) => names.has(name));
    if (partOf(node.getSourceFile().fileName)) {
      // A new component may need what the existing ones cannot do, but it is built from them where they can.
      if (available.length) report("warnings", node, "handmade", `${what}: the design system has ${available.join(" and ")}. Build the new component on it, unless it cannot look or behave as needed here.`);
    } else if (available.length) report("errors", node, "handmade", `${what} imitates a design system component. Use ${available.join(" or ")}. ${NEW_COMPONENT}`);
    else if (!equivalents.some((name) => declaredMissing.includes(name.toLowerCase())))
      report("errors", node, "undeclared-gap", `${what} is used because the design system has no ${equivalents[0]}. Add { "name": "${equivalents[0]}", "note": "..." } to "missing" in prototype.json, or use something else. ${NEW_COMPONENT}`);
  };

  for (const gap of info.missing)
    if (names.has(gap.name)) report("errors", null, "not-missing", `prototype.json lists "${gap.name}" as missing, but the design system exports it.`);

  const changes = await changesInProject(ws, system);
  if (changes) report("warnings", null, "project-components", changes);

  /** The component behind a name, however it was imported or re-exported. */
  const refuse = (/** @type {Node} */ node, /** @type {import("typescript").Symbol | undefined} */ symbol) => {
    const key = symbol && refused.get(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
    if (key) report("errors", node, "not-chosen", `The user did not choose the project's "${key}" for prototypes. Use another component, or ask the user and run: confirm ${system.id} ${key}`);
    return Boolean(key);
  };

  const suggest = (/** @type {string} */ wanted) => {
    const text = wanted.toLowerCase();
    const close = [...names].filter((name) => name.toLowerCase().includes(text) || text.includes(name.toLowerCase()) || distance(name.toLowerCase(), text) <= 2);
    return close.length ? ` Similar real components: ${close.slice(0, 5).join(", ")}.` : ` If the flow needs it, add it to "missing" in prototype.json.`;
  };

  for (const c of added) {
    if (names.has(c.name) && !c.there) report("errors", null, "new-component", `"${c.name}" is declared as a new component, but ${system.name} has one with this name. Use that, or give yours another name.`);
    if (c.there) report("warnings", null, "new-component", `"${c.name}" is in the project's code by now. Leave this prototype as it is while its approval counts. When it changes anyway, use the project's component and remove this one.`);
    if (c.closest && !names.has(c.closest)) report("errors", null, "new-component", `"closest" of "${c.name}" names "${c.closest}", which is not in ${system.name}.${suggest(c.closest)} Write null if nothing comes close.`);
  }
  for (const message of nameClashes(ws, info)) report("warnings", null, "new-component", message);

  // ---- Imports ----
  /** @returns {"system" | "native" | "other" | null} null when the import is not allowed */
  const originOf = (/** @type {string} */ specifier, /** @type {string} */ from) => {
    if (specifier === "react" || specifier === "@prototype/runtime") return "other";
    if (built.packages.some((name) => specifier === name || specifier.startsWith(`${name}/`))) return "system";
    if (specifier === "react-native") return system.platform === "mobile" ? "native" : null;
    const resolved = ts.resolveModuleName(specifier, from, options, host).resolvedModule?.resolvedFileName;
    const file = resolved ? fs.realpathSync(resolved) : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
    if (file && !file.includes("/node_modules/")) {
      if (isInside(dir, file)) return "other";
      if (built.dirs.some((d) => isInside(d, file))) return "system";
    }
    return allow.some((pattern) => matchPattern(pattern, specifier) !== null || specifier.startsWith(`${pattern}/`)) ? "other" : null;
  };

  const checkImport = (/** @type {import("typescript").ImportDeclaration | import("typescript").ExportDeclaration} */ node, /** @type {string} */ from) => {
    if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) return;
    const specifier = node.moduleSpecifier.text;
    const own = partOf(from);
    const target = ts.resolveModuleName(specifier, from, options, host).resolvedModule?.resolvedFileName;
    const local = target && !target.includes("/node_modules/") && isInside(dir, fs.realpathSync(target)) ? fs.realpathSync(target) : null;
    if (own && specifier === "@prototype/runtime") return report("errors", node, "new-component", `"${own.name}" uses the prototype's runtime, which the project does not have. Give it what it needs as parameters, also what happens on a click.`);
    if (own && local && !added.some((c) => isInside(c.dir, local))) return report("errors", node, "new-component", `"${own.name}" needs "${specifier}" of this prototype. Only its own folder goes to the project: pass data and actions as parameters, and keep types and helpers in that folder.`);
    if (!isSamples(from) && local) for (const c of added) {
      if (!isInside(c.dir, local)) continue;
      if (!own) c.used = true;
      else if (own !== c) c.inside.add(own);
    }
    const origin = originOf(specifier, from);
    if (origin === null) {
      const inSystem = Object.keys(paths).some((pattern) => pattern !== "@prototype/runtime" && matchPattern(pattern, specifier) !== null);
      if (inSystem && !ts.resolveModuleName(specifier, from, options, host).resolvedModule) {
        const wanted = specifier.split("/").at(-1) ?? specifier;
        report("errors", node, "unknown-component", `"${specifier}" does not exist in ${system.name}.${suggest(wanted.replace(/-/g, ""))}`);
      } else report("errors", node, "forbidden-import", `"${specifier}" is not part of ${system.name}. Import only the design system, react, @prototype/runtime${system.platform === "mobile" ? ", react-native layout primitives" : ""} and this prototype's own files.`);
      return;
    }
    const module = checker.getSymbolAtLocation(node.moduleSpecifier);
    const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
    const bindings = ts.isImportDeclaration(node) ? clause?.namedBindings : node.exportClause;
    const specifiers = bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) ? [...bindings.elements] : [];
    if (module && (origin === "system" || origin === "native")) {
      const real = new Set(checker.getExportsOfModule(module).map((s) => s.name));
      for (const element of specifiers) {
        const name = (element.propertyName ?? element.name).text;
        if (refuse(element, checker.getSymbolAtLocation(element.propertyName ?? element.name) ?? checker.getSymbolAtLocation(element.name))) continue;
        if (!real.has(name)) report("errors", element, "unknown-component", `"${name}" is not exported by "${specifier}".${suggest(name)}`);
        else if (origin === "native" && NATIVE[name]) handmade(element, `react-native's ${name}`, NATIVE[name]);
      }
      if (clause?.name && !refuse(clause, checker.getSymbolAtLocation(clause.name)) && !real.has("default")) report("errors", clause, "unknown-component", `"${specifier}" has no default export.`);
    }
  };

  // ---- JSX ----
  const attribute = (/** @type {import("typescript").JsxOpeningLikeElement} */ element, /** @type {string} */ name) => {
    const found = element.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name);
    const value = found && ts.isJsxAttribute(found) ? found.initializer : undefined;
    return value ? value.getText().replace(/^\{?["'`]?|["'`]?\}?$/g, "") : found ? "true" : null;
  };

  const checkElement = (/** @type {import("typescript").JsxOpeningLikeElement} */ element) => {
    const tag = element.tagName.getText();
    const intrinsic = /^[a-z]/.test(tag) && !tag.includes(".");
    if (tag.includes(".")) refuse(element, checker.getSymbolAtLocation(element.tagName));
    if (intrinsic && system.platform === "mobile") return report("errors", element, "html-in-mobile", `<${tag}> is HTML; a mobile prototype uses ${system.name} and react-native layout primitives.`);
    if (intrinsic || tag === "View") {
      const role = attribute(element, "role") ?? attribute(element, "accessibilityRole");
      const type = attribute(element, "type");
      const click = element.attributes.properties.find((p) => ts.isJsxAttribute(p) && CLICK.test(p.name.getText()));
      if (tag === "input" && type && INPUT_TYPES[type]) handmade(element, `<input type="${type}">`, INPUT_TYPES[type]);
      else if (HTML[tag]) handmade(element, `<${tag}>`, HTML[tag]);
      else if (role && ROLES[role]) handmade(element, `<${tag} role="${role}">`, ROLES[role]);
      else if (click) handmade(element, `<${tag} ${click.name?.getText()}>`, HTML.button);
      else if (tag === "svg" && !partOf(element.getSourceFile().fileName)) report("warnings", element, "handmade-icon", `Hand-drawn <svg>. Use an icon from the design system's icon set${allow.length ? ` (${allow[0]})` : ""}.`);
      looksStyled(element, `${attribute(element, "className") ?? ""}`);
    }
    if (attribute(element, "dangerouslySetInnerHTML")) report("errors", element, "raw-html", "dangerouslySetInnerHTML hides markup from this check. Build it from components.");
  };

  /** Class combinations that usually mean someone redrew a component. */
  const looksStyled = (/** @type {Node} */ node, /** @type {string} */ classes) => {
    const has = (/** @type {RegExp} */ pattern) => pattern.test(classes);
    const warn = (/** @type {string[]} */ options) => {
      const available = options.filter((name) => names.has(name));
      if (available.length) report("warnings", node, "lookalike", `This styling looks like a hand-made ${available[0]}. Use ${available.join(" or ")} unless it is plain layout.${partOf(node.getSourceFile().fileName) ? "" : ` ${NEW_COMPONENT}`}`);
    };
    if (has(/\banimate-spin\b/)) warn(["Spinner", "ActivityIndicator", "CircularProgress"]);
    else if (has(/\banimate-pulse\b/)) warn(["Skeleton"]);
    else if (has(/\brounded-full\b/) && has(/\bpx-/) && has(/\btext-/)) warn(["Badge", "Chip", "Tag"]);
    else if (has(/\brounded/) && has(/\b(shadow|bg-card)\b|\bborder(?![-\w])/) && has(/\bp[xy]?-/)) warn(["Card", "Paper", "Surface"]);
  };

  /** Whether a node renders the system, directly or through another local file. */
  const usesSystem = (/** @type {Node} */ root) => {
    let found = false;
    const visit = (/** @type {Node} */ node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const head = node.tagName.getText().split(".")[0];
        const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node.tagName) ? node.tagName.expression : node.tagName);
        const declaration = symbol?.declarations?.[0];
        const statement = declaration && ts.findAncestor(declaration, ts.isImportDeclaration);
        if (/^[A-Z]/.test(head) && statement && ts.isStringLiteral(statement.moduleSpecifier)) {
          // Icons and React helpers do not make something a design system component.
          const from = statement.moduleSpecifier.text;
          if (from.startsWith(".") || originOf(from, statement.getSourceFile().fileName) === "system") found = true;
        }
      }
      if (!found) ts.forEachChild(node, visit);
    };
    visit(root);
    return found;
  };

  const checkLocalComponent = (/** @type {Node} */ node, /** @type {string} */ name) => {
    let jsx = false;
    const visit = (/** @type {Node} */ child) => void (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child) ? (jsx = true) : ts.forEachChild(child, visit));
    visit(node);
    if (!jsx) return;
    if (added.some((c) => c.there && c.name === name)) return;
    if (names.has(name)) return report("errors", node, "shadowed-component", `Local component "${name}" has the same name as a ${system.name} component. Import the real one, or rename this if it is a page section.`);
    const twin = [...names].filter((real) => real.length >= 4 && !real.includes(".") && name.endsWith(real)).sort((a, b) => b.length - a.length)[0];
    if (twin && !usesSystem(node)) report("errors", node, "handmade", `Local component "${name}" uses nothing from ${system.name}, but ${twin} exists. Build it on ${twin}.`);
  };

  // ---- Walk every file ----
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    const visit = (/** @type {Node} */ node) => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) checkImport(node, file);
      else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) checkElement(node);
      else if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]/.test(node.name.text)) checkLocalComponent(node, node.name.text);
      else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /^[A-Z]/.test(node.name.text) && node.initializer) checkLocalComponent(node, node.name.text);
      else if (ts.isCallExpression(node)) {
        const callee = node.expression.getText();
        const first = node.arguments[0];
        if (/(^|\.)createElement$/.test(callee) && first && !ts.isIdentifier(first) && !ts.isPropertyAccessExpression(first)) report("errors", node, "dynamic-element", "createElement with a tag name hides markup from this check. Use JSX.");
        else if (node.expression.kind === ts.SyntaxKind.ImportKeyword || callee === "require") report("errors", node, "dynamic-import", "Use static imports, so every component can be checked.");
      } else if (ts.isStringLiteralLike(node) && /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|oklch)\(/i.test(node.text) && !ts.isImportDeclaration(node.parent)) report(partOf(file) ? "errors" : "warnings", node, "hardcoded-color", `"${node.text.slice(0, 40)}" hardcodes a colour. Use the design system's variables.`);
      if (system.platform === "web" && partOf(file)) {
        const size = ts.isPropertyAssignment(node) && node.name.getText() === "fontSize" ? /^(-?[\d.]+|["'`][\d.]+(px|pt)["'`])$/.exec(node.initializer.getText()) && node.getText() : ts.isStringLiteralLike(node) ? /(?<![-\w])text-\[[\d.]+(px|pt)\]/.exec(node.text)?.[0] : null;
        if (size) report("errors", node, "fixed-text-size", fixedSize(size));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    const silenced = source.text.search(/@ts-(ignore|expect-error|nocheck)/);
    if (silenced >= 0) findings.errors.push({ file: toPosix(path.relative(dir, file)), line: source.getLineAndCharacterOfPosition(silenced).line + 1, rule: "silenced-types", message: "Type errors must be fixed, not silenced." });
  }

  // A new component inside another one that is used is used as well, however deep.
  for (let more = true; more; ) {
    more = false;
    for (const c of added) if (!c.used && [...c.inside].some((outer) => outer.used)) more = c.used = true;
  }
  for (const c of added) {
    if (!c.used) report("errors", null, "new-component", `"${c.name}" is declared as a new component, but no page uses it. Use it, or remove it with its folder.`);
    const source = program.getSourceFile(fs.realpathSync(c.main ?? ""));
    const module = source && checker.getSymbolAtLocation(source);
    const exported = module && checker.getExportsOfModule(module).find((s) => s.name === c.name);
    if (!source || !exported) {
      findings.errors.push({ file: toPosix(path.relative(dir, c.main ?? "")), line: 1, rule: "new-component", message: `This file must export the new component by its name: export function ${c.name}(...).` });
      continue;
    }
    const { own, inherited } = propsOf(ts, checker, checker.getTypeOfSymbol(exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported));
    if (!own.length && !inherited) report("errors", source.statements[0] ?? null, "new-component", `"${c.name}" takes no parameters, so it always shows the same. Its data, and what happens on a click, come from outside.`);
    for (const file of c.files.filter((f) => /\.(css|scss)$/.test(f))) findings.errors.push(...[...fixedColours(file), ...(system.platform === "web" ? fixedSizes(file) : [])].map((found) => ({ file: toPosix(path.relative(dir, fs.realpathSync(file))), ...found })));
  }

  // ---- Types: wrong props, wrong variants, missing parts such as Card.Foo ----
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source || !/\.tsx?$/.test(file)) continue;
    for (const diagnostic of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
      const line = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1;
      const name = toPosix(path.relative(dir, file));
      if (reported.has(`${name}:${line}`)) continue;
      findings.errors.push({ file: name, line, rule: "types", message: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n").split("\n").slice(0, 3).join(" ").slice(0, 400) });
    }
  }
  return findings;
}

/** The lines of a stylesheet, with its comments blank. */
const cssLines = (/** @type {string} */ file) => fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " ")).split("\n");

const fixedSize = (/** @type {string} */ found) => `"${found.trim()}" stays as it is when someone uses larger text. Use the design system's type variables, or rem or em.`;

/** Text sizes in px or pt. A line height after the slash of "font" is not one. */
function fixedSizes(/** @type {string} */ file) {
  return cssLines(file).flatMap((line, i) => {
    const value = /(?:^|[\s;{])(font-size\s*:\s*[\d.]+(?:px|pt)|font\s*:[^;/}]*?\b[\d.]+(?:px|pt))\b/i.exec(line);
    return value ? [{ line: i + 1, rule: "fixed-text-size", message: fixedSize(value[1]) }] : [];
  });
}

/** A project changes its colours in one place and has more than one look, so a component that goes there uses its variables. Shadows are left alone. */
function fixedColours(/** @type {string} */ file) {
  return cssLines(file).flatMap((line, i) => {
    const value = /^\s*[\w-]*shadow[\w-]*\s*:/.test(line) ? null : /:[^;]*?(#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lch|lab)\([^)]*\))/i.exec(line);
    return value ? [{ line: i + 1, rule: "hardcoded-color", message: `"${value[1]}" hardcodes a colour. A new component uses the design system's variables, so it also fits other looks.` }] : [];
  });
}

/** Edit distance, to suggest the component the agent probably meant. */
function distance(/** @type {string} */ a, /** @type {string} */ b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

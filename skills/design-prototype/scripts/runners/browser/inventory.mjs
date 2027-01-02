// The real component inventory, read from TypeScript's view of the design
// system. Nothing here comes from documentation or from the agent's memory.
import fs from "node:fs";
import path from "node:path";
import { UserError, isInside, listFiles, readSystem, systemDir, toPosix } from "../../lib/workspace.mjs";
import { chosenNames, notChosen, onlyToLook, unconfirmed } from "../../lib/choices.mjs";
import { aliases, aliasesFor, allowed, importPath, libraryOf, stylesOf } from "./resolve.mjs";
import { loadTools, prepare, reactDirs } from "./tooling.mjs";

/**
 * @typedef {import("typescript")} TS
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 * @typedef {{ name: string, key: string, own: boolean, symbol: import("typescript").Symbol, from: string, file: string, members: string[], type: import("typescript").Type }} ComponentEntry
 *   `key` is the name the user's choice is stored under; `own` marks the project's components.
 */

const SOURCE = /\.[cm]?[jt]sx?$/;
const NOT_COMPONENTS = /\.(test|spec|stories|story|d)\.[cm]?[jt]sx?$/;

/** Absolute component folders and package names of a system, and of its library. */
export function sourcesOf(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const [own, library] = [system, libraryOf(ws, system)].map((s) => (s ? sourcesIn(ws, s) : { dirs: [], packages: [] }));
  return { dirs: [...own.dirs, ...library.dirs], packages: [...own.packages, ...library.packages], ownDirs: system.kind === "project" ? own.dirs : [] };
}

function sourcesIn(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const dirs = system.sources.flatMap((s) => ("dir" in s ? [fs.realpathSync(path.resolve(systemDir(ws, system.id), s.dir))] : []));
  const packages = system.sources.flatMap((s) => ("package" in s ? [s.package] : []));
  return { dirs, packages };
}

/** A program over the design system plus any prototype files. */
export function createProgram(/** @type {TS} */ ts, /** @type {Workspace} */ ws, /** @type {System} */ system, /** @type {string[]} */ prototypeFiles = []) {
  const { dirs, packages, ownDirs } = sourcesOf(ws, system);
  const react = reactDirs(ws, system);
  const componentFiles = dirs.flatMap((dir) => listFiles(dir)).filter((file) => SOURCE.test(file) && !NOT_COMPONENTS.test(file));
  // A tiny file that imports each package, so the compiler loads its declarations.
  const probe = path.join(ws.dir, "runtime", "__packages.ts");
  const probeText = packages.map((name, i) => `import * as p${i} from ${JSON.stringify(name)};\np${i};`).join("\n");
  /** @type {import("typescript").CompilerOptions} */
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noImplicitAny: false,
    allowJs: true,
    noEmit: true,
    skipLibCheck: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
    noUncheckedSideEffectImports: false,
    types: [],
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    paths: {
      ...aliases(ws, system),
      ...(react.types ? { react: [react.types], "react/*": [`${react.types}/*`] } : {}),
      ...(react.domTypes ? { "react-dom": [react.domTypes], "react-dom/*": [`${react.domTypes}/*`] } : {}),
    },
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.fileExists = (file) => file === probe || fileExists(file);
  host.readFile = (file) => (file === probe ? probeText : readFile(file));
  host.getSourceFile = (file, ...rest) => (file === probe ? ts.createSourceFile(file, probeText, rest[0]) : getSourceFile(file, ...rest));
  if (system.library) {
    const inside = new Map();
    const optionsFor = (/** @type {string} */ file) => {
      const paths = aliasesFor(ws, system, file);
      const key = JSON.stringify(paths);
      if (!inside.has(key)) inside.set(key, { ...options, paths: { ...options.paths, ...paths } });
      return inside.get(key);
    };
    host.resolveModuleNameLiterals = (literals, file) => literals.map((literal) => ts.resolveModuleName(literal.text, file, optionsFor(file), host));
  }
  const roots = [...componentFiles, ...prototypeFiles, path.join(ws.dir, "runtime", "assets.d.ts"), ...(packages.length ? [probe] : [])];
  const program = ts.createProgram({ rootNames: roots, options, host });
  return { program, options, host, componentFiles, dirs, ownDirs, packages, probe, project: ws.project };
}

/** Every component the system really exports. */
export function collectComponents(/** @type {TS} */ ts, /** @type {ReturnType<typeof createProgram>} */ built, /** @type {Record<string, string[]>} */ paths) {
  const { program, componentFiles, packages, probe } = built;
  const checker = program.getTypeChecker();
  /** @type {{ symbol: import("typescript").Symbol, from: string, file: string }[]} */
  const modules = [];
  for (const file of componentFiles) {
    const source = program.getSourceFile(file);
    const symbol = source && checker.getSymbolAtLocation(source);
    if (symbol) modules.push({ symbol, from: importPath(paths, file) ?? file, file });
  }
  const probeSource = packages.length ? program.getSourceFile(probe) : undefined;
  for (const statement of probeSource?.statements ?? []) {
    if (!ts.isImportDeclaration(statement)) continue;
    const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier);
    const from = /** @type {import("typescript").StringLiteral} */ (statement.moduleSpecifier).text;
    if (!symbol) throw new UserError(`Package "${from}" has no type declarations, so its real components cannot be read.`);
    modules.push({ symbol, from, file: "" });
  }

  /** @type {Map<unknown, ComponentEntry>} */
  const components = new Map();
  for (const module of modules) {
    for (const exported of checker.getExportsOfModule(module.symbol)) {
      const target = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!(target.flags & ts.SymbolFlags.Value)) continue;
      const name = exported.name === "default" ? defaultName(target, module.file) : exported.name;
      if (!/^[A-Z]/.test(name)) continue;
      const type = checker.getTypeOfSymbol(target);
      const members = type
        .getProperties()
        .filter((p) => /^[A-Z][a-z]/.test(p.name) && isComponentType(ts, checker, checker.getTypeOfSymbol(p)))
        .map((p) => p.name);
      if (type.getProperty("Provider") && type.getProperty("Consumer")) continue; // A React context.
      if (!isComponentType(ts, checker, type) && members.length === 0) continue;
      // Barrels re-export the same symbol; keep the entry with the shortest import.
      const key = module.file ? target : `${module.from}:${name}`;
      const known = components.get(key);
      if (known && known.from.length <= module.from.length) continue;
      const own = Boolean(module.file) && built.ownDirs.some((dir) => isInside(dir, module.file));
      components.set(key, { name: exported.name === "default" ? `${name} (default)` : name, key: name, own, symbol: target, from: module.from, file: module.file, members, type });
    }
  }
  const all = [...components.values()];
  // Two components of the project with one name are told apart by their file.
  for (const entry of all) if (entry.own && all.some((o) => o !== entry && o.own && o.key.split("@")[0] === entry.key)) entry.key = `${entry.key}@${toPosix(path.relative(built.project, entry.file))}`;
  return all.sort((a, b) => a.from.localeCompare(b.from) || a.name.localeCompare(b.name));
}

function defaultName(/** @type {import("typescript").Symbol} */ symbol, /** @type {string} */ file) {
  if (/^[A-Z]/.test(symbol.name)) return symbol.name;
  const base = path.basename(file).replace(SOURCE, "");
  return base === "index" ? path.basename(path.dirname(file)) : base;
}

function isComponentType(/** @type {TS} */ ts, /** @type {import("typescript").TypeChecker} */ checker, /** @type {import("typescript").Type} */ type) {
  if (type.getConstructSignatures().some((s) => s.getReturnType().getProperty("render"))) return true;
  return type.getCallSignatures().some((signature) => {
    if (signature.parameters.length > 2) return false;
    const result = signature.getReturnType();
    if (result.flags & ts.TypeFlags.Any) return true;
    return /\b(Element|ReactNode|ReactElement|ReactPortal)\b/.test(checker.typeToString(result));
  });
}

/** Props the design system itself declares; inherited DOM and React Native props are only counted. */
export function propsOf(/** @type {TS} */ ts, /** @type {import("typescript").TypeChecker} */ checker, /** @type {import("typescript").Type} */ type) {
  const signature = type.getCallSignatures()[0] ?? type.getConstructSignatures()[0];
  const parameter = signature?.parameters[0];
  if (!parameter) return { own: [], inherited: 0 };
  const propsType = checker.getTypeOfSymbol(parameter);
  /** @type {Map<string, import("typescript").Symbol>} */
  const all = new Map();
  for (const part of propsType.isUnion() ? propsType.types : [propsType]) for (const prop of checker.getPropertiesOfType(part)) if (!all.has(prop.name)) all.set(prop.name, prop);
  /** @type {string[]} */
  const own = [];
  let inherited = 0;
  for (const prop of all.values()) {
    const file = prop.declarations?.[0]?.getSourceFile().fileName ?? "";
    if (/node_modules\/(@types\/react|react-native|csstype)\//.test(file) && prop.name !== "children") {
      inherited++;
      continue;
    }
    if (prop.name === "key" || prop.name === "ref") continue;
    const text = checker
      .typeToString(checker.getNonNullableType(checker.getTypeOfSymbol(prop)), undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias)
      .replace(/import\("[^"]+"\)\./g, "")
      .replace(/string \| number \| (bigint \| )?boolean \| ReactElement<.*?\| ReactPortal( \| Promise<AwaitedReactNode>)?/, "ReactNode");
    own.push(`${prop.name}${prop.flags & ts.SymbolFlags.Optional ? "?" : ""}: ${text.length > 160 ? `${text.slice(0, 157)}...` : text}`);
  }
  return { own, inherited };
}

/** Parameters of one component, in a prototype or in the project. */
export async function parametersOf(/** @type {Workspace} */ ws, /** @type {string} */ systemId, /** @type {string} */ file, /** @type {string} */ name) {
  prepare(ws);
  const { typescript: ts } = await loadTools(ws);
  const { program } = createProgram(ts, ws, readSystem(ws, systemId), [file]);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  const exports = module ? checker.getExportsOfModule(module) : [];
  const found = exports.find((s) => s.name === name) ?? exports.find((s) => s.name === "default");
  if (!found) return null;
  const { own, inherited } = propsOf(ts, checker, checker.getTypeOfSymbol(found.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found));
  return [...own, ...(inherited ? ["standard platform props"] : [])];
}

/** CSS variables from the system's stylesheets, grouped by name with their first value. */
function cssTokens(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  /** @type {Map<string, string>} */
  const tokens = new Map();
  for (const style of stylesOf(ws, system)) {
    const text = fs.readFileSync(style, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, name, value] of text.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) if (!tokens.has(name)) tokens.set(name, value.trim());
  }
  return tokens;
}

/** Colour names of theme objects the package exports, such as MD3LightTheme.colors. */
function themeTokens(/** @type {ReturnType<typeof createProgram>} */ built, /** @type {TS} */ ts) {
  const checker = built.program.getTypeChecker();
  const statement = built.packages.length ? built.program.getSourceFile(built.probe)?.statements[0] : undefined;
  if (!statement || !ts.isImportDeclaration(statement)) return [];
  const module = checker.getSymbolAtLocation(statement.moduleSpecifier);
  return (module ? checker.getExportsOfModule(module) : [])
    .filter((symbol) => /Theme$/.test(symbol.name))
    .flatMap((symbol) => {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      if (!(target.flags & ts.SymbolFlags.Value)) return [];
      const colors = checker.getTypeOfSymbol(target).getProperty("colors");
      const names = colors ? checker.getTypeOfSymbol(colors).getProperties().map((p) => p.name) : [];
      return names.length ? [`${symbol.name}.colors: ${names.join(", ")}`] : [];
    });
}

/** Hooks and functions exported next to the components, such as `toast` or `useTheme`. */
function helperExports(/** @type {TS} */ ts, /** @type {ReturnType<typeof createProgram>} */ built, /** @type {Record<string, string[]>} */ paths) {
  const checker = built.program.getTypeChecker();
  const probe = built.program.getSourceFile(built.probe)?.statements.filter(ts.isImportDeclaration) ?? [];
  const modules = [
    ...built.componentFiles.map((file) => ({ node: built.program.getSourceFile(file), from: importPath(paths, file) ?? file })),
    ...probe.map((statement) => ({ node: statement.moduleSpecifier, from: statement.moduleSpecifier.getText().slice(1, -1) })),
  ];
  return modules.flatMap(({ node, from }) => {
    const symbol = node && checker.getSymbolAtLocation(node);
    const names = (symbol ? checker.getExportsOfModule(symbol) : [])
      .filter((s) => /^[a-z]/.test(s.name) && s.name !== "default" && (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s).flags & ts.SymbolFlags.Value)
      .map((s) => s.name);
    return names.length ? [`  "${from}": ${names.join(", ")}`] : [];
  });
}

export async function describeComponents(/** @type {Workspace} */ ws, /** @type {string} */ systemId, /** @type {string[]} */ names) {
  const system = readSystem(ws, systemId);
  const open = unconfirmed(ws, system);
  prepare(ws);
  const { typescript: ts } = await loadTools(ws);
  const built = createProgram(ts, ws, system);
  const all = collectComponents(ts, built, aliases(ws, system));
  const chosen = chosenNames(ws, system);
  /** @type {(c: (typeof all)[number]) => boolean} */
  const mayUse = (c) => !c.own || !chosen || chosen.has(c.key);
  // Before the choice there is nothing else to show: the user chooses from these.
  const components = open ? all : all.filter(mayUse);
  if (!all.length) throw new UserError(`No exported components found for "${systemId}". Check "sources" in .prototypes/systems/${systemId}/system.json.`);
  const checker = built.program.getTypeChecker();

  if (names.length) {
    const shown = names
      .map((wanted) => {
        const [root, member] = wanted.split(".");
        const called = (/** @type {(typeof all)[number]} */ c) => c.key === root || c.name.replace(" (default)", "") === root;
        const entry = components.find((c) => c.name.replace(" (default)", "") === root) ?? all.find(called);
        if (!entry || (member && !entry.members.includes(member))) return `${wanted}: NOT IN THIS SYSTEM. Record it under "missing" if the flow needs it.`;
        const memberSymbol = member ? entry.type.getProperty(member) : undefined;
        const { own, inherited } = propsOf(ts, checker, memberSymbol ? checker.getTypeOfSymbol(memberSymbol) : entry.type);
        return [
          ...(open || mayUse(entry) ? [] : [notChosen(systemId, root)]),
          `${wanted}  (${entry.name.endsWith("(default)") ? `import ${root} from` : `import { ${root} } from`} "${entry.from}")`,
          ...(!member && entry.members.length ? [`  parts: ${entry.members.map((m) => `${root}.${m}`).join(", ")}`] : []),
          ...own.map((prop) => `  ${prop}`),
          ...(inherited ? [`  ... plus ${inherited} standard platform props`] : []),
        ].join("\n");
      })
      .join("\n\n");
    return open ? `${onlyToLook(systemId)}\n\n${shown}` : shown;
  }

  /** @type {Map<string, string[]>} */
  const byModule = new Map();
  // The project's own come first, as they do in a prototype.
  for (const c of components.toSorted((a, b) => Number(b.own) - Number(a.own))) byModule.set(c.from, [...(byModule.get(c.from) ?? []), c.members.length ? `${c.name} {${c.members.join(", ")}}` : c.name]);
  const tokens = [...cssTokens(ws, system)].filter(([, value]) => !/^var\(--[\w-]+\)$/.test(value));
  const helpers = helperExports(ts, built, aliases(ws, system));
  const themes = themeTokens(built, ts);
  const library = libraryOf(ws, system);
  return [
    ...(open ? [onlyToLook(systemId), `Which of them cannot be used alone, and why: find ${systemId}`, ""] : []),
    `${system.name}: ${components.length} components (platform: ${system.platform})`,
    ...(library ? [`Use the project's own first. What it lacks comes from ${library.name}${library.sources.some((s) => "dir" in s) ? ', imported from "@library/..."' : ""}.`] : []),
    ...[...byModule].map(([from, list]) => `  "${from}": ${list.join(", ")}`),
    ...(helpers.length ? ["", "Helpers:", ...helpers] : []),
    ...(allowed(ws, system).length ? ["", `Also importable: ${allowed(ws, system).join(", ")}`] : []),
    ...(tokens.length ? ["", "Style variables:", `  ${tokens.map(([name, value]) => `${name}: ${value}`).join("; ")}`] : []),
    ...(themes.length ? ["", "Theme tokens (read them with the library's theme hook):", ...themes.map((t) => `  ${t}`)] : []),
    "",
    `Props: components ${systemId} <Name> [<Name.Part> ...]`,
  ].join("\n");
}

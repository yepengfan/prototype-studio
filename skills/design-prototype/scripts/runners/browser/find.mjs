// The project's own components, with the reason when one cannot be used alone.
import fs from "node:fs";
import path from "node:path";
import { changesSince, readChoice } from "../../lib/choices.mjs";
import { UserError, readSystem, toPosix } from "../../lib/workspace.mjs";
import { collectComponents, createProgram, propsOf } from "./inventory.mjs";
import { aliases } from "./resolve.mjs";
import { loadTools, prepare } from "./tooling.mjs";

/**
 * @typedef {import("typescript").SourceFile} SourceFile
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/choices.mjs").Component} Component
 */

/** What a component cannot get outside the app. Read from the code of the component and the project files it uses. */
/** @type {[RegExp, string][]} */
const PROBLEMS = [
  [/from\s+["'](next\/(?!font)[\w/]+|server-only|@remix-run\/[\w-]+|astro:[\w-]+|\$app\/[\w-]+|gatsby)["']/, "needs its framework's server or router"],
  [/^\s*["'](use server)["']/m, "needs its framework's server or router"],
  [/\b(useSession|useUser|useCurrentUser|useAuth|useClerk|getServerSession|signIn|signOut)\s*\(/, "needs the app's data, network or login"],
  [/\b(useQuery|useMutation|useInfiniteQuery|useSuspenseQuery|useSWR|useSWRMutation|useLazyQuery|useSubscription|fetch|axios(?:\.\w+)?|createClient)\s*(?:<[^>()]*>)?\(/, "needs the app's data, network or login"],
];
/** What the user's setup file can supply. */
/** @type {[RegExp, string][]} */
const NEEDS = [
  [/from\s+["'](react-router(?:-dom)?|@tanstack\/react-router|wouter|expo-router|@react-navigation\/[\w-]+)["']/, "a router"],
  [/\b(useTranslation|useTranslations|useIntl|useLingui)\s*\(/, "translations"],
  [/\b(useSelector|useDispatch|useAppSelector|useAppDispatch)\s*\(/, "a store"],
];

/** @returns {Promise<{ components: Component[], notes: string[] }>} */
export async function findComponents(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  // The library is not the project's: leave it out here.
  const { library: _library, ...system } = readSystem(ws, id);
  prepare(ws);
  const { typescript: ts } = await loadTools(ws);
  const built = createProgram(ts, ws, system);
  const { program, options, host } = built;
  const checker = program.getTypeChecker();
  const entries = collectComponents(ts, built, aliases(ws, system));

  /** @typedef {{ problem?: string, needs: string[], uses: string[] }} Facts */
  /** @type {Map<string, Facts>} */
  const facts = new Map();
  /** What one file says about itself, and the project files its imports are declared in. */
  const read = (/** @type {string} */ file) => {
    const known = facts.get(file);
    if (known) return known;
    /** @type {Facts} */
    const result = { needs: [], uses: [] };
    facts.set(file, result);
    const source = program.getSourceFile(file);
    if (!source) return result;
    /** @type {Origins} */
    const origins = { files: [], packages: [] };
    for (const statement of source.statements) {
      // What a file only passes on is not used by its components.
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      const names = !clause || (bindings && ts.isNamespaceImport(bindings)) ? ["*"] : [];
      if (clause?.name && isValue(clause.name)) names.push("default");
      if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.filter((e) => !e.isTypeOnly && isValue(e.name)).map((e) => (e.propertyName ?? e.name).text));
      for (const name of names) follow(statement.moduleSpecifier.text, file, name, origins);
    }
    result.uses.push(...origins.files);
    // Comments could mention anything. Imports were followed above.
    const code = source.text.replace(/\/\*[\s\S]*?\*\/|(?<![:"'\w])\/\/[^\n]*/g, "").replace(/\bfrom\s*(["'])[^"'\n]+\1/g, "");
    const text = [code, ...origins.packages.map((name) => `from "${name}"`)].join("\n");
    for (const [pattern, why] of PROBLEMS) {
      const match = pattern.exec(text);
      if (match) result.problem ??= `${why} (${match[1]})`;
    }
    for (const [pattern, what] of NEEDS) {
      const match = pattern.exec(text);
      if (match) result.needs.push(`${what} (${match[1]})`);
    }
    return result;
  };
  /** Types are gone when the page runs. What cannot be resolved counts as a value. */
  const isValue = (/** @type {import("typescript").Node} */ name) => {
    const symbol = checker.getSymbolAtLocation(name);
    const real = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    return !real?.declarations?.length || Boolean(real.flags & ts.SymbolFlags.Value);
  };
  /** @typedef {{ files: string[], packages: string[] }} Origins */
  /**
   * Where one imported name comes from: the project file that declares it, or the
   * package. Index files pass on many names, and only this one matters. "*" is all.
   * @type {(specifier: string, importer: string, name: string, found: Origins, seen?: Set<string>) => void}
   */
  const follow = (specifier, importer, name, found, seen = new Set()) => {
    const file = ts.resolveModuleName(specifier, importer, options, host).resolvedModule?.resolvedFileName;
    if (!file || file.includes("/node_modules/")) return void found.packages.push(specifier);
    if (seen.has(`${file} ${name}`)) return;
    seen.add(`${file} ${name}`);
    const source = /\.[cm]?[jt]sx?$/.test(file) ? program.getSourceFile(file) : undefined;
    if (!source) return;
    const module = checker.getSymbolAtLocation(source);
    const local = new Set(module ? checker.getExportsOfModule(module).map((s) => s.name) : []);
    if (name === "*") {
      found.files.push(file);
      for (const each of local) follow(specifier, importer, each, found, seen);
      return;
    }
    /** @type {string[]} */
    const everything = [];
    for (const statement of source.statements) {
      if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) continue;
      const from = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
      if (!statement.exportClause) everything.push(from ?? "");
      else if (ts.isNamespaceExport(statement.exportClause)) {
        if (from && statement.exportClause.name.text === name) return follow(from, file, "*", found, seen);
      } else {
        const element = statement.exportClause.elements.find((e) => e.name.text === name);
        if (!element) continue;
        if (element.isTypeOnly || !isValue(element.name)) return;
        const original = (element.propertyName ?? element.name).text;
        if (from) return follow(from, file, original, found, seen);
        const imported = importOf(source, original);
        return imported ? follow(imported.from, file, imported.name, found, seen) : void found.files.push(file);
      }
    }
    if (!module?.exports?.has(ts.escapeLeadingUnderscores(name))) {
      for (const from of everything) {
        const target = ts.resolveModuleName(from, file, options, host).resolvedModule?.resolvedFileName;
        const next = target && program.getSourceFile(target);
        const other = next && checker.getSymbolAtLocation(next);
        if (other && checker.getExportsOfModule(other).some((s) => s.name === name)) return follow(from, file, name, found, seen);
      }
    }
    found.files.push(file);
  };
  /** The import that brings a name into a file, if it is not made there. */
  const importOf = (/** @type {SourceFile} */ source, /** @type {string} */ name) => {
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const from = statement.moduleSpecifier.text;
      const { name: main, namedBindings } = statement.importClause;
      if (main?.text === name) return { from, name: "default" };
      if (!namedBindings) continue;
      if (ts.isNamespaceImport(namedBindings)) {
        if (namedBindings.name.text === name) return { from, name: "*" };
        continue;
      }
      const element = namedBindings.elements.find((e) => e.name.text === name);
      if (element) return { from, name: (element.propertyName ?? element.name).text };
    }
  };
  /** Follow the project's own imports: a hook two files away needs the login just the same. */
  const expects = (/** @type {string} */ file) => {
    const files = new Set([file]);
    /** @type {{ problem?: string, needs: Set<string> }} */
    const result = { needs: new Set() };
    // A set also visits what is added while it is read.
    for (const next of files) {
      const { problem, needs, uses } = read(next);
      result.problem ??= problem;
      for (const need of needs) result.needs.add(need);
      for (const use of uses) files.add(use);
    }
    return result;
  };

  const components = entries.map((entry) => {
    const { problem, needs } = expects(entry.symbol.declarations?.[0].getSourceFile().fileName ?? entry.file);
    const { own, inherited } = propsOf(ts, checker, entry.type);
    const names = own.map((prop) => prop.split(":")[0]);
    /** @type {Component} */
    const component = { name: entry.key, from: entry.from, place: toPosix(path.relative(fs.realpathSync(ws.project), path.dirname(entry.file))), params: names.length || inherited ? `  ${[...names, ...(inherited ? ["..."] : [])].join(", ")}` : "" };
    if (needs.size) component.needs = `${[...needs].join(" and ")}; supply it in setup.tsx`;
    if (problem) component.problem = problem;
    return component;
  });

  const known = new Set(entries.map((entry) => entry.key.split("@")[0]));
  for (const file of built.componentFiles) {
    const source = program.getSourceFile(file);
    for (const name of source ? privateComponents(ts, source) : []) {
      if (known.has(name)) continue;
      known.add(name);
      components.push({ name, from: toPosix(path.relative(ws.project, file)), place: toPosix(path.relative(ws.project, path.dirname(file))), params: "", impossible: true, problem: "not public: its file does not export it" });
    }
  }
  if (!entries.length) throw new UserError(`No exported components in ${built.dirs.map((d) => toPosix(path.relative(ws.project, d))).join(", ")}. Name the right folder: find --platform ${system.platform} --dir <folder>`);
  return { components, notes: [`Folders: ${built.dirs.map((d) => toPosix(path.relative(fs.realpathSync(ws.project), d))).join(", ")}. To use others: find ${id} --dir <folder> [--dir ...]`] };
}

/** What changed in the project since the user chose, or "". */
export async function changesInProject(/** @type {Workspace} */ ws, /** @type {import("../../lib/workspace.mjs").System} */ system) {
  const choice = system.kind === "project" ? readChoice(ws, system.id) : null;
  return choice ? changesSince((await findComponents(ws, system.id)).components, choice, system.id) : "";
}

/** Components a file keeps to itself. */
function privateComponents(/** @type {import("typescript")} */ ts, /** @type {SourceFile} */ source) {
  const exported = new Set(source.statements.flatMap((s) => (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause) ? s.exportClause.elements.map((e) => (e.propertyName ?? e.name).text) : ts.isExportAssignment(s) ? [s.expression.getText()] : [])));
  const rendersJsx = (/** @type {import("typescript").Node} */ node) => {
    let found = false;
    const visit = (/** @type {import("typescript").Node} */ child) => void (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child) ? (found = true) : found || ts.forEachChild(child, visit));
    visit(node);
    return found;
  };
  return source.statements.flatMap((statement) => {
    if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return [];
    const named = ts.isFunctionDeclaration(statement) ? [statement] : ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [];
    return named.flatMap((d) => (d.name && ts.isIdentifier(d.name) && /^[A-Z][a-z]/.test(d.name.text) && !exported.has(d.name.text) && rendersJsx(d) ? [d.name.text] : []));
  });
}

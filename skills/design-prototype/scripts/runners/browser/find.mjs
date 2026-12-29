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
    // Comments could mention anything.
    const text = source.text.replace(/\/\*[\s\S]*?\*\/|(?<![:"'\w])\/\/[^\n]*/g, "");
    for (const [pattern, why] of PROBLEMS) {
      const match = pattern.exec(text);
      if (match) result.problem ??= `${why} (${match[1]})`;
    }
    for (const [pattern, what] of NEEDS) {
      const match = pattern.exec(text);
      if (match) result.needs.push(`${what} (${match[1]})`);
    }
    for (const statement of source.statements) {
      // What a file only passes on is not used by its components.
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const target = ts.resolveModuleName(statement.moduleSpecifier.text, file, options, host).resolvedModule?.resolvedFileName;
      if (target) result.uses.push(...declaredIn(statement, target).filter((f) => !f.includes("/node_modules/") && /\.[cm]?[jt]sx?$/.test(f)));
    }
    return result;
  };
  /** An index file passes on many names: follow only the imported ones, to the files that declare them. */
  const declaredIn = (/** @type {import("typescript").ImportDeclaration} */ statement, /** @type {string} */ target) => {
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    const module = checker.getSymbolAtLocation(statement.moduleSpecifier);
    if (!clause || !module) return [target];
    const all = bindings && ts.isNamespaceImport(bindings);
    const names = [...(clause.name ? [clause.name] : []), ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.filter((e) => !e.isTypeOnly).map((e) => e.name) : [])];
    const symbols = [...names.map((name) => checker.getSymbolAtLocation(name)), ...(all ? checker.getExportsOfModule(module) : [])];
    return symbols.flatMap((symbol) => {
      const real = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      if (!real?.declarations?.length) return [target];
      return real.flags & ts.SymbolFlags.Value ? real.declarations.map((d) => d.getSourceFile().fileName) : [];
    });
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
    const component = { name: entry.key, from: entry.from, params: names.length || inherited ? `  ${[...names, ...(inherited ? ["..."] : [])].join(", ")}` : "" };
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
      components.push({ name, from: toPosix(path.relative(ws.project, file)), params: "", impossible: true, problem: "not public: its file does not export it" });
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

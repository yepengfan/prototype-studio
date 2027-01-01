// The project's own SwiftUI components: public views of local Swift packages,
// built where they are and never copied or changed. The compiler's symbol graph
// says what exists, what is public and which parameters it takes.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UserError, isInside, systemDir, toPosix, writeJson } from "../../lib/workspace.mjs";
import { arch, buildProblem, withBuild } from "./build.mjs";
import { writeIfChanged } from "./project.mjs";
import { isMac, targetOf } from "./platforms.mjs";
import { bodyFrom, swiftFiles, viewsIn } from "./source.mjs";
import { must, run } from "./tools.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 * @typedef {import("../../lib/choices.mjs").Component} Component
 * @typedef {{ dir: string, name: string, products: string[], sources: string[], inner?: string[], problem?: string }} Package
 *   `sources` are the folders of the targets its libraries offer, `inner` the local packages it uses.
 * @typedef {{ name: string, module: string, kind: string, public: boolean, inits: string[], types: string[], file?: string, line?: number, doc: string }} Declared
 * @typedef {{ components: Component[], declared: Map<string, Declared>, helpers: string[], modules: string[], symbols: any[], relations: any[] }} Inventory
 */

const APP_TARGET = "in an app or extension target, which has its own @main and cannot be imported; move it to a local package to use it";

// ---- Which packages ----

export function packageDirs(/** @type {Workspace} */ ws) {
  return swiftFiles(ws.project).filter((file) => path.basename(file) === "Package.swift").map((file) => path.dirname(file));
}

/** @type {Map<string, Promise<Package>>} */
const manifests = new Map();
export const readPackage = (/** @type {string} */ dir) => manifests.get(dir) ?? (manifests.set(dir, loadPackage(dir)), /** @type {Promise<Package>} */ (manifests.get(dir)));

async function loadPackage(/** @type {string} */ dir) {
  /** @type {Package} */
  const found = { dir, name: path.basename(dir), products: [], sources: [] };
  // Outside the package: reading it must not leave a build folder there.
  const { code, out } = await run("xcrun", ["swift", "package", "--package-path", dir, "--scratch-path", path.join(fs.realpathSync("/tmp"), "design-prototype-manifests"), "dump-package"]);
  const start = out.indexOf("{\n");
  if (code !== 0 || start < 0) return { ...found, problem: `its Package.swift cannot be read (${out.trim().split("\n").at(-1)?.slice(0, 200)})` };
  const manifest = JSON.parse(out.slice(start, out.lastIndexOf("}") + 1));
  found.name = manifest.name;

  const libraries = manifest.products.filter((/** @type {any} */ p) => p.type.library);
  found.products = libraries.map((/** @type {any} */ p) => p.name);
  /** @type {Map<string, any>} */
  const targets = new Map(manifest.targets.map((/** @type {any} */ t) => [t.name, t]));
  const reached = new Set(libraries.flatMap((/** @type {any} */ p) => p.targets));
  for (const name of reached)
    for (const dependency of targets.get(name)?.dependencies ?? []) {
      const [target] = dependency.byName ?? dependency.target ?? [];
      if (targets.has(target)) reached.add(target);
    }
  const used = [...reached].map((name) => targets.get(name)).filter(Boolean);
  found.sources = used.map((t) => path.resolve(dir, t.path ?? path.join("Sources", t.name)));

  const remote = manifest.dependencies.flatMap((/** @type {any} */ d) => (d.sourceControl ?? d.registry ?? []).map((/** @type {any} */ s) => s.identity));
  const plugin = used.find((t) => t.pluginUsages?.length);
  const macro = used.find((t) => t.type === "macro");
  if (!libraries.length) found.problem = "it offers no library, only an app";
  else if (remote.length) found.problem = `it depends on ${remote.join(", ")}, which must be downloaded; packages with downloads are not supported`;
  else if (plugin) found.problem = `its target ${plugin.name} runs a build plug-in, which is not supported`;
  else if (macro) found.problem = `its target ${macro.name} is a macro, which is not supported`;
  else
    for (const { path: other } of manifest.dependencies.flatMap((/** @type {any} */ d) => d.fileSystem ?? [])) {
      const inner = await readPackage(fs.existsSync(other) ? fs.realpathSync(other) : other);
      if (inner.problem) found.problem = `it depends on ${inner.name}: ${inner.problem}`;
      found.inner = [...new Set([...(found.inner ?? []), inner.dir, ...(inner.inner ?? [])])];
    }
  return found;
}

/** The packages of a project system, read again every time. */
export const packagesOf = (/** @type {Workspace} */ ws, /** @type {System} */ system) =>
  Promise.all(
    system.sources.flatMap((s) => {
      if (!("dir" in s)) return [];
      const dir = path.resolve(systemDir(ws, system.id), s.dir);
      if (!fs.existsSync(path.join(dir, "Package.swift"))) throw new UserError(`The Swift package ${toPosix(path.relative(ws.project, dir))} is gone. If it moved, run: find ${system.id}`);
      return [readPackage(fs.realpathSync(dir))];
    }),
  );

/**
 * The packages of a project system for its platform. What a package declares under
 * `platforms:` is a minimum version, not a list of what works, so only a build tells.
 * On the Mac, packages that were tried and failed keep the reason until they change.
 */
export async function packagesFor(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const packages = await packagesOf(ws, system);
  if (!isMac(system.platform)) return packages;
  const known = readVerdicts(ws, system);
  return packages.map((p) => {
    const problem = !p.problem && known[p.dir]?.source === sourceOf(p) && known[p.dir].problem;
    return problem ? { ...p, problem } : p;
  });
}

/** @typedef {Record<string, { source: string, problem: string | null }>} Verdicts */
const verdictFile = (/** @type {Workspace} */ ws, /** @type {System} */ system) => path.join(ws.cache, `components-${system.id}`, "builds.json");

/** @returns {Verdicts} */
function readVerdicts(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  try {
    return JSON.parse(fs.readFileSync(verdictFile(ws, system), "utf8"));
  } catch {
    return {};
  }
}

/** Changes when any of its code changes. Its own dependencies are built with it, so they count too. */
function sourceOf(/** @type {Package} */ p) {
  const hash = createHash("sha256");
  for (const dir of [p.dir, ...(p.inner ?? [])]) for (const file of swiftFiles(dir)) hash.update(path.relative(dir, file)).update(fs.readFileSync(file));
  return hash.digest("hex").slice(0, 16);
}

/** Build each package alone, to learn which of them do not work on the Mac and why. */
export async function tryPackages(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const packages = (await packagesOf(ws, system)).filter((p) => !p.problem);
  /** @type {Verdicts} */
  const verdicts = {};
  for (const p of packages) {
    const problem = await withBuild(ws, "components", system.id, emptyApp(ws, system, [p]), async (build) => (build.code === 0 ? null : whyNot(ws, build)));
    verdicts[p.dir] = { source: sourceOf(p), problem };
  }
  writeJson(verdictFile(ws, system), verdicts);
}

/** Why a package does not build for the Mac, in plain words. Exported for the tests. */
export function whyNot(/** @type {Workspace} */ ws, /** @type {Pick<import("./build.mjs").Build, "errors" | "out">} */ { errors, out }) {
  const module = /(?:no such module|Unable to resolve module dependency:) '(UIKit|WatchKit|CoreTelephony|ActivityKit)'/.exec(out)?.[1];
  if (module) return `its code needs ${module}, so it works on iPhone only`;
  const { file, line, message } = errors.find((e) => /unavailable in macOS/.test(e.message)) ?? errors[0] ?? {};
  const where = file ? ` (${toPosix(path.relative(ws.project, file))}:${line})` : "";
  const absent = /'([^']+)' is unavailable in macOS/.exec(message ?? "")?.[1];
  if (absent) return `it uses ${absent}, which the Mac does not have, so it works on iPhone only${where}`;
  return `it does not build for the Mac: ${message ?? buildProblem(out)}${where}`;
}

/** An app that shows nothing, to build packages without a prototype. */
function emptyApp(/** @type {Workspace} */ ws, /** @type {System} */ system, /** @type {Package[]} */ packages) {
  const app = path.join(ws.cache, `components-${system.id}`, "Empty.swift");
  writeIfChanged(app, "import SwiftUI\n\n@main\nstruct Empty: App {\n    var body: some Scene { WindowGroup { Text(verbatim: \"\") } }\n}\n");
  return { platform: system.platform, app: [app], packages: usablePackages(packages), language: "en" };
}

export const usablePackages = (/** @type {Package[]} */ packages) => packages.filter((p) => !p.problem).map((p) => ({ path: p.dir, products: p.products, inner: p.inner ?? [] }));

// ---- What they declare ----

const COMPONENT = /^SwiftUI(?:Core)?\.(View|ViewModifier|\w+Style)$/;
/** App services a view may reach for by itself. */
const SERVICES = /\b(URLSession|EKEventStore|CNContactStore|CLLocationManager|PHPhotoLibrary|HKHealthStore|CKContainer|ASAuthorizationController|LAContext|UNUserNotificationCenter|Keychain\w*)\b/;

/** Built modules. One that failed can leave its folder behind with nothing to read in it. Exported for the tests. */
export function modulesIn(/** @type {string} */ products) {
  return fs.readdirSync(products, { withFileTypes: true }).filter((f) => f.name.endsWith(".swiftmodule"))
    .filter((f) => !f.isDirectory() || fs.readdirSync(path.join(products, f.name)).some((inner) => inner.endsWith(".swiftmodule")))
    .map((f) => f.name.slice(0, -".swiftmodule".length)).sort();
}

/**
 * Read the components out of built modules.
 * @param {string} products  Folder with the built .swiftmodule files.
 * @param {string} scratch
 * @param {string} platform
 * @returns {Promise<Inventory>}
 */
export async function readInventory(products, scratch, platform) {
  const target = targetOf(platform);
  const triple = target.triple(arch, await target.version());
  const sdk = (await must("xcrun", ["--sdk", target.sdk, "--show-sdk-path"])).trim();
  const modules = modulesIn(products).filter((name) => name !== "Prototype" && name !== "Walk");
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.mkdirSync(scratch, { recursive: true });
  await Promise.all(
    modules.map((module) =>
      must("xcrun", ["swift-symbolgraph-extract", "-module-name", module, "-I", products, "-F", path.join(products, "PackageFrameworks"), "-target", triple, "-sdk", sdk, "-minimum-access-level", "private", "-skip-synthesized-members", "-output-dir", scratch]),
    ),
  );
  /** @type {any[]} */
  const symbols = [];
  /** @type {any[]} */
  const relations = [];
  for (const file of fs.readdirSync(scratch)) {
    const graph = JSON.parse(fs.readFileSync(path.join(scratch, file), "utf8"));
    symbols.push(...graph.symbols.map((/** @type {any} */ s) => ({ ...s, module: graph.module.name, id: s.identifier.precise })));
    relations.push(...graph.relationships);
  }
  return inventory(symbols, relations, modules);
}

const written = (/** @type {any} */ symbol) => symbol.declarationFragments.map((/** @type {any} */ f) => f.spelling).join("");
const isPublic = (/** @type {any} */ symbol) => symbol.accessLevel === "public" || symbol.accessLevel === "open";
/** `init(places: Int)` from the whole declaration. */
const callOf = (/** @type {any} */ symbol) =>
  written(symbol).replace(/^.*?\binit(\?)?(<[^>]*>)?\(/s, "(").replace(/@\w+(\([^)]*\))? /g, "").replace(/\s+/g, " ").replace(/ where .*$/, "").replace(/\) (async |throws )+/g, ") ").trim();

/** @param {any[]} symbols @param {any[]} relations @param {string[]} modules @returns {Inventory} */
function inventory(symbols, relations, modules) {
  /** @type {Map<string, string>} */
  const conforms = new Map();
  for (const r of relations) {
    const kind = r.kind === "conformsTo" && COMPONENT.exec(r.targetFallback ?? "")?.[1];
    if (kind && conforms.get(r.source) !== "View") conforms.set(r.source, kind);
  }
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const owners = new Map(relations.filter((r) => r.kind === "memberOf").map((r) => [r.source, r.target]));
  /** @type {Map<string, any[]>} */
  const inits = new Map();
  for (const s of symbols) if (s.kind.identifier === "swift.init") inits.set(owners.get(s.id) ?? "", [...(inits.get(owners.get(s.id) ?? "") ?? []), s]);

  /** @type {Map<string, Declared>} */
  const declared = new Map();
  const taken = new Set();
  for (const [id, kind] of conforms) {
    const s = byId.get(id);
    if (!s || !/^swift\.(struct|enum|class)$/.test(s.kind.identifier)) continue;
    const own = s.pathComponents.join(".");
    const name = taken.has(own) ? `${s.module}.${own}` : own;
    taken.add(own);
    const open = (inits.get(id) ?? []).filter(isPublic);
    declared.set(name, {
      name,
      module: s.module,
      kind,
      public: isPublic(s),
      inits: open.map(callOf),
      types: [...new Set(open.flatMap((i) => i.declarationFragments.map((/** @type {any} */ f) => f.preciseIdentifier)).filter((precise) => byId.has(precise)))],
      file: s.location ? fileURLToPath(s.location.uri) : undefined,
      line: s.location?.position.line,
      doc: (s.docComment?.lines ?? []).map((/** @type {any} */ l) => l.text).join(" ").trim(),
    });
  }

  /** @type {Map<string, string>} */
  const bodies = new Map();
  for (const d of declared.values()) bodies.set(d.name, d.file && fs.existsSync(d.file) ? bodyFrom(fs.readFileSync(d.file, "utf8"), d.line ?? 0) : "");
  /** What a view and the views inside it expect from outside. */
  const expects = (/** @type {string} */ name, seen = new Set()) => {
    const needs = new Set();
    const services = new Set();
    const visit = (/** @type {string} */ current) => {
      if (seen.has(current)) return;
      seen.add(current);
      const body = bodies.get(current) ?? "";
      for (const [, type] of body.matchAll(/@Environment\((\w[\w.]*)\.self\)/g)) needs.add(type);
      for (const [, type] of body.matchAll(/@EnvironmentObject[^:\n]*:\s*(\w[\w.]*)/g)) needs.add(type);
      if (/@Query\b|\\\.modelContext\b/.test(body)) needs.add("a SwiftData model container");
      const service = SERVICES.exec(body);
      if (service) services.add(service[1]);
      for (const other of bodies.keys()) if (other !== current && new RegExp(`\\b${other.split(".").at(-1)}\\s*[({]`).test(body)) visit(other);
    };
    visit(name);
    return { needs: [...needs], services: [...services] };
  };

  const components = [...declared.values()].map((d) => {
    const { needs, services } = expects(d.name);
    /** @type {Component} */
    const component = { name: d.name, from: `import ${d.module}`, params: d.inits.length ? shortest(d.inits) : "" };
    if (d.kind !== "View") component.params += `  (${d.kind === "ViewModifier" ? "modifier" : d.kind})`;
    if (needs.length) component.needs = `${needs.join(" and ")} in the environment; supply demo data in Setup.swift`;
    if (!d.public) return { ...component, impossible: true, problem: "not public" };
    if (!d.inits.length) return { ...component, impossible: true, problem: "public, but without a public initialiser" };
    if (services.length) return { ...component, problem: `needs the app's data, network or login (${services.join(", ")})` };
    return component;
  });

  const helpers = symbols
    .filter((s) => isPublic(s) && /^swift\.(method|property|type\.property|type\.method)$/.test(s.kind.identifier) && !byId.has(owners.get(s.id) ?? ""))
    .map((s) => `${s.pathComponents.join(".")}  ${written(s).replace(/@\w+(\([^)]*\))? |public |nonisolated /g, "").slice(0, 160)}`);
  const others = symbols.filter((s) => isPublic(s) && /^swift\.(struct|enum|class|protocol)$/.test(s.kind.identifier) && !conforms.has(s.id) && s.pathComponents.length === 1);
  if (others.length) helpers.push(`Other public types: ${others.map((s) => s.pathComponents[0]).sort().join(", ")}`);
  return { components: components.sort((a, b) => a.name.localeCompare(b.name)), declared, helpers, modules, symbols, relations };
}

const shortest = (/** @type {string[]} */ list) => list.toSorted((a, b) => a.length - b.length)[0];

/** Build the packages and read what they offer now. */
export async function findInPackages(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  let packages = await packagesFor(ws, system);
  /** @type {Component[]} */
  const components = [];
  /** @type {string[]} */
  const notes = [];
  /** @type {Inventory | null} */
  let found = null;

  const read = () =>
    withBuild(ws, "components", system.id, emptyApp(ws, system, packages), async (build) => {
      if (build.code === 0) return readInventory(build.products, path.join(ws.cache, `components-${system.id}`, "symbols"), system.platform);
      if (isMac(system.platform)) return null;
      const { file, line, message } = build.errors[0] ?? {};
      const why = file ? `${toPosix(path.relative(ws.project, file))}:${line}: ${message}` : buildProblem(build.out);
      throw new UserError(`The project's own package does not build for iPhone, so its components cannot be read:\n${why}\nThis is the project's code. Tell the user; do not change it for a prototype.`);
    });
  if (packages.some((p) => !p.problem)) {
    found = await read();
    if (!found) {
      // One package can only work on iPhone while the others are fine.
      await tryPackages(ws, system);
      packages = await packagesFor(ws, system);
      if (packages.some((p) => !p.problem)) found = await read();
      if (!found && packages.some((p) => !p.problem)) throw new UserError("Each of the project's packages builds for the Mac, but not all of them together. Name the ones to use: find --platform swiftui-mac --dir <folder>");
    }
    components.push(...(found?.components ?? []));
  }

  // Everything else is read as text, only to say why it cannot be used.
  const known = new Set(components.map((c) => c.name));
  const offered = packages.filter((p) => !p.problem).flatMap((p) => p.sources);
  for (const file of swiftFiles(ws.project)) {
    if (offered.some((dir) => isInside(dir, file)) || path.basename(file) === "Package.swift") continue;
    const owner = packages.find((p) => p.problem && isInside(p.dir, file));
    for (const name of viewsIn(file)) {
      if (known.has(name)) continue;
      known.add(name);
      components.push({ name, from: toPosix(path.relative(ws.project, file)), params: "", impossible: true, problem: owner?.products.length ? `in the package ${owner.name}: ${owner.problem}` : APP_TARGET });
    }
  }
  for (const p of packages) if (p.problem) notes.push(`Package ${p.name} cannot be used: ${p.problem}.`);
  return { components, notes, inventory: /** @type {Inventory | null} */ (found) };
}

/** Initialisers of one component, and how to make the demo data they take. */
export function describeOwn(/** @type {Inventory} */ found, /** @type {string} */ name) {
  const d = found.declared.get(name);
  const component = found.components.find((c) => c.name === name);
  if (!d || !component) return null;
  const lines = [`${name}  (import ${d.module})${d.kind === "View" ? "" : `  ${d.kind}`}`];
  if (d.doc) lines.push(`  ${d.doc.slice(0, 300)}`);
  if (component.problem) lines.push(`  ${component.impossible ? "Cannot be used" : "Careful"}: ${component.problem}`);
  if (component.needs) lines.push(`  Needs ${component.needs}`);
  lines.push(...d.inits.map((i) => `  ${name}${i}`));

  // The project's own types in those parameters, and in turn in theirs.
  const byId = new Map(found.symbols.map((s) => [s.id, s]));
  const queue = [...d.types];
  const seen = new Set();
  /** @type {string[]} */
  const types = [];
  while (queue.length && seen.size < 14) {
    const id = /** @type {string} */ (queue.shift());
    const type = byId.get(id);
    if (seen.has(id) || !type || !/^swift\.(struct|class|enum|protocol)$/.test(type.kind.identifier)) continue;
    seen.add(id);
    const own = type.pathComponents.join(".");
    const members = found.symbols.filter((s) => s.module === type.module && isPublic(s) && s.pathComponents.length === type.pathComponents.length + 1 && s.pathComponents.slice(0, -1).join(".") === own);
    const inits = members.filter((s) => s.kind.identifier === "swift.init" && !/\bfrom( \w+)?: any Decoder\b|\brawValue:/.test(written(s)));
    const cases = members.filter((s) => s.kind.identifier === "swift.enum.case").map((s) => `.${s.pathComponents.at(-1)}`);
    const ready = members.filter((s) => /^swift\.type\.(property|method)$/.test(s.kind.identifier) && s.declarationFragments.some((/** @type {any} */ f) => f.preciseIdentifier === id)).map((s) => `.${s.pathComponents.at(-1)}`);
    // An "any FocusStore" needs one of the types that are one.
    const fits = found.relations.filter((r) => r.kind === "conformsTo" && r.target === id).map((r) => byId.get(r.source)).filter((s) => s && isPublic(s));
    types.push(`  ${type.kind.identifier.replace("swift.", "")} ${own}  (import ${type.module})`, ...inits.slice(0, 3).map((i) => `    ${own}${callOf(i)}`), ...(cases.length ? [`    ${cases.join(", ")}`] : []), ...(ready.length ? [`    ready made: ${ready.join(", ")}`] : []), ...(fits.length ? [`    one of: ${fits.map((s) => s.pathComponents.join(".") + (shortest(found.symbols.filter((i) => i.kind.identifier === "swift.init" && isPublic(i) && i.pathComponents.slice(0, -1).join(".") === s.pathComponents.join(".")).map(callOf)) ?? "")).join(", ")}`] : []));
    for (const init of inits.slice(0, 3)) for (const f of init.declarationFragments) if (f.preciseIdentifier && byId.has(f.preciseIdentifier)) queue.push(f.preciseIdentifier);
  }
  if (types.length) lines.push("  Types for its demo data:", ...types.map((line) => `  ${line}`));
  return lines.join("\n");
}

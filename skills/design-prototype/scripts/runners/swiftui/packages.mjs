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
import { isMac, settingFor, targetOf } from "./platforms.mjs";
import { bodyFrom, codeFor, codeOnly, declarationsIn, rangeFrom, structsIn, swiftFiles } from "./source.mjs";
import { must, run } from "./tools.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 * @typedef {import("../../lib/choices.mjs").Component} Component
 * @typedef {{ dir: string, name: string, products: string[], sources: string[], inner?: string[], problem?: string }} Package
 *   `sources` are the folders of the targets its libraries offer, `inner` the local packages it uses.
 * @typedef {{ name: string, module: string, kind: string, public: boolean, inits: string[], types: string[], file?: string, line?: number, doc: string, optional: string[] }} Declared
 *   `optional`: what it reads from the environment only if somebody put it there.
 * @typedef {{ name: string, place: string }} Widget
 * @typedef {{ components: Component[], widgets: Widget[], declared: Map<string, Declared>, helpers: string[], modules: string[], symbols: any[], relations: any[] }} Inventory
 */

const APP_TARGET = "in an app or extension target, which has its own @main and cannot be imported; move it to a local package to use it";

// ---- Which packages ----

export function packageDirs(/** @type {Workspace} */ ws) {
  return swiftFiles(ws.project).filter((file) => path.basename(file) === "Package.swift").map((file) => path.dirname(file));
}

/** What its Package.swift calls it, also when Swift cannot read that file. The folder can have any name. */
const nameIn = (/** @type {string} */ dir) => {
  const file = path.join(dir, "Package.swift");
  // A package that another one needs can be missing, such as a submodule that is not checked out.
  return fs.existsSync(file) ? /\bPackage\s*\(\s*name\s*:\s*"([^"\\]+)"/.exec(fs.readFileSync(file, "utf8"))?.[1] : undefined;
};

/** @type {Map<string, Promise<Package>>} */
const manifests = new Map();
export const readPackage = (/** @type {string} */ dir) => manifests.get(dir) ?? (manifests.set(dir, loadPackage(dir)), /** @type {Promise<Package>} */ (manifests.get(dir)));

async function loadPackage(/** @type {string} */ dir) {
  /** @type {Package} */
  const found = { dir, name: nameIn(dir) ?? path.basename(dir), products: [], sources: [] };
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
const WIDGET = /^(?:SwiftUI|WidgetKit)\.(?:Control)?Widget$/;
/** App services a view may reach for by itself. */
const SERVICES = /\b(URLSession|EKEventStore|CNContactStore|CLLocationManager|PHPhotoLibrary|HKHealthStore|CKContainer|ASAuthorizationController|LAContext|UNUserNotificationCenter|Keychain\w*)\b/g;
/** The same for a model that a view is given, with everything else that makes the system ask for a permission. */
const MODEL_SERVICES = new RegExp(`${SERVICES.source}|\\b(CLLocationUpdate|AVCaptureDevice|AVAudioApplication|SFSpeechRecognizer|CBCentralManager|ATTrackingManager|CMPedometer|CMMotionActivityManager|MPMediaLibrary|NWBrowser|NWConnection|NWListener)\\b`);
/** What only a Live Activity has. */
const LIVE = /\b(ActivityConfiguration|ActivityViewContext|DynamicIsland\w*)\b/;
/** A widget that is nowhere but on the Lock Screen. */
const LOCK_SCREEN = /\.supportedFamilies\(\s*\[\s*(?:\.accessory\w+\s*,?\s*)+\]\s*\)/;
/** Some models ask for a permission as soon as they exist, and then a dialog of the system ends the check. */
const HOW_TO_GIVE = "Create it in Setup.swift with invented data, but read its initialiser first: if it asks for a permission, or uses the network or a login, do not create it. Leave the component out then, and use another.";
/** A view that is no component by itself. */
const INNER = "view used only inside another one or its file";
/** What the build of a prototype sets in the project's packages. */
const PACKAGE_FLAGS = ["DEBUG", "SWIFT_PACKAGE"];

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
  return inventory(symbols, relations, modules, { ...(await settingFor(platform, arch, modules)), flags: PACKAGE_FLAGS });
}

const written = (/** @type {any} */ symbol) => symbol.declarationFragments.map((/** @type {any} */ f) => f.spelling).join("");
const isPublic = (/** @type {any} */ symbol) => symbol.accessLevel === "public" || symbol.accessLevel === "open";
/** `init(places: Int)` from the whole declaration. */
const callOf = (/** @type {any} */ symbol) =>
  written(symbol).replace(/^.*?\binit(\?)?(<[^>]*>)?\(/s, "(").replace(/@\w+(\([^)]*\))? /g, "").replace(/\s+/g, " ").replace(/ where .*$/, "").replace(/\) (async |throws )+/g, ") ").trim();

/**
 * Exported for the tests.
 * @param {any[]} symbols @param {any[]} relations @param {string[]} modules
 * @param {import("./source.mjs").Setting} setting  What the modules were built for, to read their text the same way.
 * @returns {Inventory}
 */
export function inventory(symbols, relations, modules, setting) {
  /** @type {Map<string, Set<string>>} */
  const conforms = new Map();
  /** In the order the compiler names them as components: of two with one name, the first has the short one, in every saved choice too. @type {Set<string>} */
  const listed = new Set();
  for (const r of relations) {
    if (r.kind !== "conformsTo") continue;
    conforms.set(r.source, (conforms.get(r.source) ?? new Set()).add(r.targetFallback ?? ""));
    if (COMPONENT.test(r.targetFallback ?? "")) listed.add(r.source);
  }
  /** View before everything else: a shape is one too. */
  const kindOf = (/** @type {string} */ id) => {
    const kinds = [...(conforms.get(id) ?? [])].flatMap((name) => COMPONENT.exec(name)?.[1] ?? []);
    return kinds.includes("View") ? "View" : kinds.at(-1);
  };
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const owners = new Map(relations.filter((r) => r.kind === "memberOf").map((r) => [r.source, r.target]));
  /** @type {Map<string, any[]>} */
  const members = new Map();
  for (const s of symbols) members.set(owners.get(s.id) ?? "", [...(members.get(owners.get(s.id) ?? "") ?? []), s]);
  const initsOf = (/** @type {string} */ id) => (members.get(id) ?? []).filter((s) => s.kind.identifier === "swift.init" && isPublic(s));
  /** @type {Map<string, string>} */
  const texts = new Map();
  const textOf = (/** @type {string | undefined} */ file) => {
    if (!file) return "";
    if (!texts.has(file)) texts.set(file, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
    return texts.get(file) ?? "";
  };

  /** The compiler does not say where private types are, so they are looked up in the files it names. @type {Map<string, { file: string, line: number }> | undefined} */
  let unnamed;
  const placeOf = (/** @type {any} */ s) => {
    if (s.location) return { file: fileURLToPath(s.location.uri), line: /** @type {number} */ (s.location.position.line) };
    if (!unnamed) {
      unnamed = new Map();
      for (const [file, module] of new Map(symbols.flatMap((each) => (each.location ? [[fileURLToPath(each.location.uri), each.module]] : []))))
        for (const { name, line } of declarationsIn(builtOf(file).code)) if (!unnamed.has(`${module}.${name}`)) unnamed.set(`${module}.${name}`, { file, line });
    }
    return unnamed.get(`${s.module}.${s.pathComponents.join(".")}`);
  };

  /** @type {Map<string, ReturnType<typeof codeFor>>} */
  const built = new Map();
  const builtOf = (/** @type {string | undefined} */ file) => {
    const code = built.get(file ?? "") ?? codeFor(textOf(file), setting);
    built.set(file ?? "", code);
    return code;
  };

  /** @type {Map<string, Declared>} */
  const declared = new Map();
  /** @type {Map<string, string>} */
  const ids = new Map();
  const taken = new Set();
  for (const id of listed) {
    const kind = kindOf(id);
    const s = byId.get(id);
    if (!kind || !s || !/^swift\.(struct|enum|class)$/.test(s.kind.identifier)) continue;
    const own = s.pathComponents.join(".");
    const name = taken.has(own) ? `${s.module}.${own}` : own;
    taken.add(own);
    const open = initsOf(id);
    ids.set(name, id);
    declared.set(name, {
      name,
      module: s.module,
      kind,
      public: isPublic(s),
      inits: open.map(callOf),
      types: [...new Set(open.flatMap((i) => i.declarationFragments.map((/** @type {any} */ f) => f.preciseIdentifier)).filter((precise) => byId.has(precise)))],
      ...placeOf(s),
      doc: (s.docComment?.lines ?? []).map((/** @type {any} */ l) => l.text).join(" ").trim(),
      optional: [],
    });
  }

  /** What is really built of each view, and what depends on a condition nobody can decide here. @type {Map<string, { code: string, unsure: { from: number, to: number, condition: string }[], all: string }>} */
  const bodies = new Map();
  for (const d of declared.values()) {
    const text = textOf(d.file);
    const { code, unsure } = builtOf(d.file);
    const [from, to] = text ? rangeFrom(code, d.line ?? 0) : [0, 0];
    bodies.set(d.name, { code: code.slice(from, to), unsure: unsure.map((u) => ({ ...u, from: u.from - from, to: u.to - from })), all: text && byId.get(ids.get(d.name) ?? "").location ? bodyFrom(text, d.line ?? 0) : "" });
  }

  /**
   * The models a view reads from the environment. The compiler lists its properties with their types, and only
   * those that are built. The text says which are found by their type: one with a key has a value of its own.
   */
  const modelsOf = (/** @type {string} */ name) =>
    (members.get(ids.get(name) ?? "") ?? []).flatMap((s) => {
      const text = written(s);
      const byKey = text.startsWith("@Environment ") && !new RegExp(`@Environment\\s*\\(\\s*[\\w.]+\\.self\\s*\\)(?:(?!\\bvar\\b|@Environment)[^=;{}])*\\bvar\\s+${s.pathComponents.at(-1)}\\b`).test(bodies.get(name)?.code ?? "");
      if (!/^@Environment(Object)? /.test(text) || byKey) return [];
      // Of "Store<Item>? { get }" only the Store.
      const fragments = s.declarationFragments.slice(s.declarationFragments.findIndex((/** @type {any} */ f) => f.spelling.startsWith(":")) + 1);
      const end = fragments.findIndex((/** @type {any} */ f) => /^(<|\?| ?\{)/.test(f.spelling));
      const type = fragments.slice(0, end < 0 ? undefined : end).findLast((/** @type {any} */ f) => f.kind === "typeIdentifier");
      return type ? [{ type: type.spelling, id: type.preciseIdentifier, optional: /\?\s*(\{[^}]*\})?\s*$/.test(text) }] : [];
    });

  const calls = [...bodies.keys()].map((name) => ({ name, pattern: new RegExp(`\\b${name.split(".").at(-1)}\\s*[({]`, "g") }));
  /** The views some code makes, with every place. Read once: many views share the ones inside them. @type {Map<string, { name: string, places: number[] }[]>} */
  const made = new Map();
  const viewsMadeIn = (/** @type {string} */ code) => {
    const known = made.get(code) ?? calls.map(({ name, pattern }) => ({ name, places: [...code.matchAll(pattern)].map((m) => m.index) })).filter(({ places }) => places.length);
    made.set(code, known);
    return known;
  };
  /** What a view and the views inside it expect from outside. `all`: as versions up to 0.4.0 read it, without looking at conditions. */
  const expects = (/** @type {string} */ name, all = false) => {
    /** @type {Map<string, string | undefined>} */
    const needs = new Map();
    /** @type {Set<string>} */
    const optional = new Set();
    /** @type {Map<string, string>} */
    const services = new Map();
    /** With the condition each was seen under: a use that is certain counts more than one that is not. @type {Map<string, string>} */
    const seen = new Map();
    /** `givers`: the code of the views around it that give a model to what is inside. `condition`: what it depends on that it is used at all. */
    const visit = (/** @type {string} */ current, /** @type {string[]} */ givers = [], condition = "") => {
      if (seen.has(current) && (condition || !seen.get(current))) return;
      seen.set(current, condition);
      const body = bodies.get(current);
      const code = (all ? body?.all : body?.code) ?? "";
      const unsureAt = (/** @type {number} */ index) => (!all && body?.unsure.find((u) => index >= u.from && index < u.to)?.condition) || "";
      const when = (/** @type {number[]} */ places) => condition || (places.some((index) => !unsureAt(index)) ? "" : unsureAt(places[0]));
      for (const { type, id, optional: maybe } of modelsOf(current)) {
        if (maybe) optional.add(type);
        else if (!givers.some((giver) => new RegExp(`\\b${type}\\b`).test(giver))) needs.set(type, id);
      }
      if (/@Query\b|\\\.modelContext\b/.test(code)) needs.set("a SwiftData model container", undefined);
      /** @type {Map<string, number[]>} */
      const used = new Map();
      for (const m of code.matchAll(SERVICES)) used.set(m[1], [...(used.get(m[1]) ?? []), m.index]);
      for (const [service, places] of used) if (services.get(service) !== "") services.set(service, when(places));
      const inside = /\.environment(Object)?\(\s*(?!\\)/.test(code) ? [...givers, code] : givers;
      for (const { name: other, places } of viewsMadeIn(code)) if (other !== current) visit(other, inside, when(places));
    };
    visit(name);
    return { needs, optional: [...optional].filter((type) => !needs.has(type)), services };
  };

  /** A service that a model uses, itself or through the types of the project it makes. */
  const serviceOf = (/** @type {string | undefined} */ id, seen = new Set()) => {
    const place = byId.has(id ?? "") && placeOf(byId.get(id ?? ""));
    if (!place || seen.has(id)) return "";
    seen.add(id);
    const body = bodyFrom(builtOf(place.file).code, place.line);
    const [found] = MODEL_SERVICES.exec(body) ?? [];
    if (found) return found;
    for (const other of symbols)
      if (other.id !== id && /^swift\.(struct|class|actor|enum)$/.test(other.kind.identifier) && new RegExp(`\\b${other.pathComponents.at(-1)}\\s*(\\(|\\.shared\\b)`).test(body)) {
        const inner = /** @type {string} */ (serviceOf(other.id, seen));
        if (inner) return inner;
      }
    return "";
  };
  /** Why nobody outside its package can, or should, make this model. "" when that is fine. */
  const refused = (/** @type {string} */ type, /** @type {string | undefined} */ id) => {
    const s = byId.get(id ?? "");
    if (!s) return "";
    if (!isPublic(s)) return `needs ${type} in the environment, which is not public, so a prototype cannot give it`;
    const ready = symbols.some((m) => isPublic(m) && /^swift\.type\.(property|method)$/.test(m.kind.identifier) && m.declarationFragments.some((/** @type {any} */ f) => f.preciseIdentifier === id));
    if (!initsOf(s.id).length && !ready) return `needs ${type} in the environment, which has no public initialiser, so a prototype cannot give it`;
    const service = serviceOf(id);
    return service && `needs ${type} in the environment, which uses ${service}. Do not create it in a prototype: the system's own dialog can stop the check`;
  };

  const components = [...declared.values()].map((d) => {
    const { needs, optional, services } = expects(d.name);
    d.optional = optional;
    const s = byId.get(ids.get(d.name) ?? "");
    /** @type {Component} */
    const component = { name: d.name, from: `import ${d.module}`, place: d.module, params: d.inits.length ? shortest(d.inits) : "" };
    const shape = [...(conforms.get(s.id) ?? [])].some((name) => /^SwiftUI(Core)?\.(Insettable)?Shape$/.test(name));
    const part = shape ? "shape" : d.kind === "ViewModifier" ? "modifier" : d.kind !== "View" ? "style" : "";
    if (part) component.params += `  (${part === "style" ? d.kind : part})`;
    const inner = /private$/.test(s.accessLevel) || s.pathComponents.length > 1;
    if (part || (inner && !d.public)) component.part = part || INNER;
    if (!d.public) return { ...component, impossible: true, problem: "not public" };
    if (!d.inits.length) return { ...component, impossible: true, problem: "public, but without a public initialiser" };
    if (needs.size) component.needs = `${[...needs.keys()].join(" and ")} in the environment`;
    const certain = [...services].filter(([, condition]) => !condition).map(([service]) => service);
    if (certain.length) return { ...component, problem: `needs the app's data, network or login (${certain.join(", ")})` };
    for (const [type, id] of needs) {
      const why = refused(type, id);
      if (why) return { ...component, needs: undefined, problem: why };
    }
    if (services.size) component.hint = `may need the app's data, network or login: whether it uses ${[...services].map(([service, condition]) => `${service} depends on ${condition}`).join(", and ")}, and that cannot be decided here`;
    if (expects(d.name, true).services.size) component.unblocked = true;
    return component;
  });
  const widgets = [...conforms].flatMap(([id, names]) => ([...names].some((name) => WIDGET.test(name)) && byId.has(id) ? [{ name: byId.get(id).pathComponents.join("."), place: byId.get(id).module }] : []));

  const helpers = symbols
    .filter((s) => isPublic(s) && /^swift\.(method|property|type\.property|type\.method)$/.test(s.kind.identifier) && !byId.has(owners.get(s.id) ?? ""))
    .map((s) => `${s.pathComponents.join(".")}  ${written(s).replace(/@\w+(\([^)]*\))? |public |nonisolated /g, "").slice(0, 160)}`);
  const others = symbols.filter((s) => isPublic(s) && /^swift\.(struct|enum|class|protocol)$/.test(s.kind.identifier) && !kindOf(s.id) && s.pathComponents.length === 1);
  if (others.length) helpers.push(`Other public types: ${others.map((s) => s.pathComponents[0]).sort().join(", ")}`);
  return { components: components.sort((a, b) => a.name.localeCompare(b.name)), widgets, declared, helpers, modules, symbols, relations };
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
  const widgets = [...(found?.widgets ?? [])];
  const setting = await settingFor(system.platform, arch, found?.modules);
  const offered = packages.filter((p) => !p.problem).flatMap((p) => p.sources);
  /** @type {string[]} */
  const texts = [];
  for (const file of swiftFiles(ws.project)) {
    if (path.basename(file) === "Package.swift") continue;
    const text = fs.readFileSync(file, "utf8");
    texts.push(text);
    if (offered.some((dir) => isInside(dir, file))) continue;
    const owner = packages.find((p) => p.problem && isInside(p.dir, file));
    const from = toPosix(path.relative(ws.project, file));
    const place = path.posix.dirname(from);
    const { code, unsure } = codeFor(text, owner ? { ...setting, flags: PACKAGE_FLAGS } : setting);
    for (const { name } of structsIn(code, "Widget")) widgets.push({ name, place });
    for (const { name, index, own } of structsIn(code, "View")) {
      if (known.has(name)) continue;
      known.add(name);
      const condition = unsure.find((u) => index >= u.from && index < u.to)?.condition;
      components.push({ name, from, place, params: "", impossible: true, problem: owner?.products.length ? `in the package ${owner.name}: ${owner.problem}` : APP_TARGET, ...(own ? { part: INNER } : {}), ...(condition ? { condition } : {}) });
    }
  }
  if (isMac(system.platform)) markLive(components, texts);
  if (components.some((c) => c.needs && !c.problem)) notes.push(`What a component needs in the environment: ${HOW_TO_GIVE[0].toLowerCase()}${HOW_TO_GIVE.slice(1)}`);
  if (widgets.length) notes.push(`Widgets are left out: ${widgetNames(widgets)}. The system draws a widget outside the app, so no page can hold one. To show how it looks, use the view inside it, if that is in this list.`);
  for (const p of packages) if (p.problem) notes.push(`Package ${p.name} cannot be used: ${p.problem}.`);
  return { components, notes, widgets, inventory: /** @type {Inventory | null} */ (found) };
}

/** "HarvestWidget (OrchardKit), DayWidget (App/Widgets)" */
const widgetNames = (/** @type {Widget[]} */ widgets) => widgets.map(({ name, place }) => `${name} (${place})`).sort().join(", ");

/**
 * A view made for a Live Activity or the Lock Screen builds for the Mac like any other. Only its use tells:
 * everything in the project that uses it is a Live Activity, or is used by nothing else. Exported for the tests.
 */
export function markLive(/** @type {Component[]} */ components, /** @type {string[]} */ texts) {
  /** @type {Map<string, string>} */
  const code = new Map();
  for (const text of texts) for (const { name, body } of declarationsIn(codeOnly(text))) if (!/_Previews$/.test(name)) code.set(name, `${code.get(name) ?? ""}\n${body}`);
  /** @type {Map<string, boolean>} */
  const known = new Map();
  const isLive = (/** @type {string} */ name) => {
    const before = known.get(name);
    if (before !== undefined) return before;
    // Two that only use each other say nothing.
    known.set(name, false);
    const own = code.get(name) ?? "";
    const uses = new RegExp(`\\b${name}\\s*[({]`);
    const users = [...code].filter(([other, body]) => other !== name && uses.test(body)).map(([other]) => other);
    const live = LIVE.test(own) || LOCK_SCREEN.test(own) || (users.length > 0 && users.every(isLive));
    known.set(name, live);
    return live;
  };
  const any = [...code.values()].some((body) => LIVE.test(body) || LOCK_SCREEN.test(body));
  for (const c of components) {
    if (c.problem) continue;
    const name = /** @type {string} */ (c.name.split(".").at(-1));
    if (any && isLive(name)) c.problem = "the project uses it only for a Live Activity or a Lock Screen widget, which a Mac app does not show";
    else if (/LiveActivity|LockScreen|DynamicIsland/.test(name)) c.hint = "by its name this is for a Live Activity or the Lock Screen, which a Mac app does not show. Leave it out, unless the user says otherwise";
  }
}

/** Initialisers of one component, and how to make the demo data they take. */
export function describeOwn(/** @type {Inventory} */ found, /** @type {Component} */ component) {
  const { name } = component;
  const d = found.declared.get(name);
  if (!d) return null;
  const lines = [`${name}  (import ${d.module})${d.kind === "View" ? "" : `  ${d.kind}`}`];
  if (d.doc) lines.push(`  ${d.doc.slice(0, 300)}`);
  if (component.problem) lines.push(`  ${component.impossible ? "Cannot be used" : "Careful"}: ${component.problem}`);
  if (component.needs) lines.push(`  Needs ${component.needs}. ${HOW_TO_GIVE}`);
  if (component.hint) lines.push(`  Careful: ${component.hint}.`);
  if (d.optional.length) lines.push(`  Works without ${d.optional.join(" and ")} in the environment. Do not create ${d.optional.length > 1 ? "them" : "it"} for a prototype.`);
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

// Finding, naming and explaining the project's own components, without Xcode: the compiler's
// list is written by hand here, in the form that swift-symbolgraph-extract gives it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { allowApproved, changesSince, compare, describeFound, readChoice, saveChoice, unconfirmed } from "../skills/design-prototype/scripts/lib/choices.mjs";
import { addReview, readHistory, statusOf } from "../skills/design-prototype/scripts/lib/reviews.mjs";
import { folderName, listSystems, markChecked, projectSystem, readPrototype, readSystem, revisionOf, workspaceAt, writeJson } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { describeOwn, inventory, markLive, readPackage } from "../skills/design-prototype/scripts/runners/swiftui/packages.mjs";
import { codeFor, codeOnly, holds, structsIn } from "../skills/design-prototype/scripts/runners/swiftui/source.mjs";
import { inWords, megabytes } from "../skills/design-prototype/scripts/runners/swiftui/tools.mjs";
import { info, makeWorkspace } from "./helpers.mjs";

/** @typedef {import("../skills/design-prototype/scripts/runners/swiftui/source.mjs").Setting} Setting */

const modules = (/** @type {string[]} */ here, /** @type {string[]} */ elsewhere) => (/** @type {string} */ name) => (here.includes(name) ? true : elsewhere.includes(name) ? false : null);
/** @type {Setting} */
const phone = { os: "iOS", arch: "arm64", flags: ["DEBUG"], canImport: modules(["UIKit", "ActivityKit"], ["AppKit"]) };
/** @type {Setting} */
const mac = { os: "macOS", arch: "arm64", flags: ["DEBUG"], canImport: modules(["AppKit", "ActivityKit"], ["UIKit"]) };

// ---- Conditions ----

test("a condition is decided for iPhone and Mac, and left open when it cannot be", () => {
  for (const [condition, onPhone, onMac] of /** @type {[string, boolean | null, boolean | null][]} */ ([
    ["os(iOS)", true, false],
    ["os(macOS)", false, true],
    ["!os(macOS)", true, false],
    ["os(iOS) || os(visionOS)", true, false],
    ["os(watchOS)||os(tvOS)", false, false],
    ["canImport(UIKit)", true, false],
    ["canImport(AppKit) && !targetEnvironment(macCatalyst)", false, true],
    ["targetEnvironment(simulator)", true, false],
    ["!(os(iOS) || os(macOS))", false, false],
    ["!os(iOS) && os(macOS) || canImport(UIKit)", true, true],
    ["arch(arm64)", true, true],
    ["DEBUG", true, true],
    ["true", true, true],
    // Nobody here knows these, but the other half can still settle it.
    ["ORCHARD_BETA", null, null],
    ["!ORCHARD_BETA", null, null],
    ["os(iOS) && ORCHARD_BETA", null, false],
    ["os(iOS) || ORCHARD_BETA", true, null],
    ["canImport(OrchardCloud)", null, null],
    ["canImport(UIKit, _version: 27)", null, false],
    ["swift(>=6.0)", null, null],
    ["compiler(>=6.2) && os(macOS)", false, null],
    ["hasFeature(Embedded)", null, null],
    ["os(iOS) &&", null, null],
  ])) assert.deepEqual([holds(condition, phone), holds(condition, mac)], [onPhone, onMac], condition);
});

test("only the branch that is built counts, lines stay in place, and an open condition is named", () => {
  const text = `struct Always: View {}
#if os(macOS)
struct Desk: View {}
#elseif os(iOS)
struct Phone: View {}
  #if ORCHARD_BETA
struct Beta: View {}
  #else
struct Stable: View {}
  #endif
#else
struct Other: View {}
#endif // "#if os(macOS)"
struct Last: View {}
`;
  const views = (/** @type {Setting} */ setting) => {
    const { code, unsure } = codeFor(text, setting);
    assert.equal(code.length, text.length);
    return structsIn(code, "View").map(({ name, index }) => [name, code.slice(0, index).split("\n").length, unsure.find((u) => index >= u.from && index < u.to)?.condition]);
  };
  assert.deepEqual(views(phone), [["Always", 1, undefined], ["Phone", 5, undefined], ["Beta", 7, "#if ORCHARD_BETA"], ["Stable", 9, "#else of #if ORCHARD_BETA"], ["Last", 14, undefined]]);
  assert.deepEqual(views(mac), [["Always", 1, undefined], ["Desk", 3, undefined], ["Last", 14, undefined]]);
  // After an open condition, the next branch is open too, unless it cannot be.
  const open = codeFor("#if ORCHARD_BETA\na\n#elseif os(iOS)\nb\n#else\nc\n#endif\n", phone);
  assert.deepEqual([open.code.trim().split(/\s+/), open.unsure.map((u) => u.condition)], [["a", "b"], ["#if ORCHARD_BETA", "#elseif os(iOS)"]]);
});

// ---- What the compiler lists ----

/**
 * Write a package and list it as the compiler does. Private types get no place, as there.
 * @param {import("node:test").TestContext} t @param {string} code
 * @param {{ name: string, is?: string, access?: string, kind?: string, inits?: string[], reads?: [string, string, string?][] }[]} types
 *   `reads`: properties with @Environment, as name and type.
 */
function compiled(t, code, types, setting = phone) {
  const { project } = makeWorkspace(t);
  const file = path.join(project, "Kit.swift");
  fs.writeFileSync(file, code);
  const lines = code.split("\n");
  /** @type {any[]} */
  const symbols = [];
  /** @type {any[]} */
  const relations = [];
  const module = "OrchardKit";
  const idOf = (/** @type {string} */ name) => `s:${name}`;
  for (const { name, is, access = "public", kind = "swift.struct", inits = ["init()"], reads = [] } of types) {
    const line = lines.findIndex((each) => new RegExp(`\\b(struct|class) ${name}\\b`).test(each));
    const common = { module, accessLevel: access };
    symbols.push({ ...common, id: idOf(name), kind: { identifier: kind }, pathComponents: [name], declarationFragments: [{ kind: "text", spelling: name }], ...(access === "private" ? {} : { location: { uri: pathToFileURL(file).href, position: { line, character: 0 } } }) });
    for (const protocol of is?.split(" ") ?? []) relations.push({ kind: "conformsTo", source: idOf(name), targetFallback: protocol });
    for (const [i, init] of inits.entries()) {
      symbols.push({ ...common, id: `${idOf(name)}.init${i}`, kind: { identifier: "swift.init" }, pathComponents: [name, init], declarationFragments: [{ kind: "text", spelling: init }] });
      relations.push({ kind: "memberOf", source: `${idOf(name)}.init${i}`, target: idOf(name) });
    }
    for (const [property, type, attribute = "Environment"] of reads) {
      const bare = type.replace("?", "");
      symbols.push({ ...common, accessLevel: "private", id: `${idOf(name)}.${property}`, kind: { identifier: "swift.property" }, pathComponents: [name, property], declarationFragments: [
        { kind: "attribute", spelling: "@" }, { kind: "attribute", spelling: attribute }, { kind: "text", spelling: " " }, { kind: "attribute", spelling: "@" }, { kind: "attribute", spelling: "MainActor" }, { kind: "text", spelling: " " },
        { kind: "keyword", spelling: "var" }, { kind: "text", spelling: " " }, { kind: "identifier", spelling: property }, { kind: "text", spelling: ": " }, { kind: "typeIdentifier", spelling: bare, preciseIdentifier: idOf(bare) },
        { kind: "text", spelling: `${type.endsWith("?") ? "?" : ""} { ` }, { kind: "keyword", spelling: "get" }, { kind: "text", spelling: " }" }] });
      relations.push({ kind: "memberOf", source: `${idOf(name)}.${property}`, target: idOf(name) });
    }
  }
  const found = inventory(symbols, relations, [module], setting);
  return { ...found, of: (/** @type {string} */ name) => /** @type {NonNullable<(typeof found.components)[0]>} */ (found.components.find((c) => c.name === name)) };
}
const VIEW = "SwiftUICore.View";
const MODEL = { kind: "swift.class" };

test("a model that is optional is no need, and nobody is told to create it", (t) => {
  const found = compiled(t, `
final class ReminderCenter { init() { UNUserNotificationCenter.current().requestAuthorization() } }
public struct ReminderCard: View { @Environment(ReminderCenter.self) private var center: ReminderCenter? }
`, [
    { name: "ReminderCenter", ...MODEL, access: "internal" },
    { name: "ReminderCard", is: VIEW, reads: [["center", "ReminderCenter?"]] },
  ]);
  const card = found.of("ReminderCard");
  assert.deepEqual([card.needs, card.problem, card.hint], [undefined, undefined, undefined]);
  const text = describeOwn(found, card) ?? "";
  assert.match(text, /Works without ReminderCenter in the environment\. Do not create it for a prototype\./);
  assert.doesNotMatch(text, /Needs|Setup\.swift/);
});

test("a model that cannot or must not be made keeps the component out, with the reason", (t) => {
  const found = compiled(t, `
final class ReminderCenter {}
public struct ReminderList: View { @Environment(ReminderCenter.self) private var center }
public final class Sealed {}
public struct SealedPanel: View { @EnvironmentObject private var sealed: Sealed }
private final class Permission { init() { UNUserNotificationCenter.current().requestAuthorization() } }
public final class AlarmModel { private let permission = Permission() }
public struct AlarmPanel: View {
    @Environment(AlarmModel.self)
    private var model
}
public final class HarvestStore {}
public struct HarvestPanel: View { @Environment(HarvestStore.self) private var store; var body: some View { HarvestInside() } }
private struct HarvestInside: View { @Environment(Season.self) var season }
public struct KeyedPanel: View { @Environment(\\.harvest) private var store }
public struct ShelfPanel: View { @State var shelf = ReminderCenter(); var body: some View { ReminderRow().environment(shelf) } }
struct ReminderRow: View { @Environment(ReminderCenter.self) private var center }
`, [
    { name: "ReminderCenter", ...MODEL, access: "internal" },
    { name: "ReminderList", is: VIEW, reads: [["center", "ReminderCenter"]] },
    { name: "Sealed", ...MODEL, inits: [] },
    { name: "SealedPanel", is: VIEW, reads: [["sealed", "Sealed", "EnvironmentObject"]] },
    { name: "Permission", ...MODEL, access: "private" },
    { name: "AlarmModel", ...MODEL },
    { name: "AlarmPanel", is: VIEW, reads: [["model", "AlarmModel"]] },
    { name: "HarvestStore", ...MODEL },
    { name: "HarvestPanel", is: VIEW, reads: [["store", "HarvestStore"]] },
    { name: "HarvestInside", is: VIEW, access: "private", reads: [["season", "Season"]] },
    { name: "KeyedPanel", is: VIEW, reads: [["store", "HarvestStore"]] },
    { name: "ShelfPanel", is: VIEW },
    { name: "ReminderRow", is: VIEW, access: "internal", reads: [["center", "ReminderCenter"]] },
  ]);
  assert.match(found.of("ReminderList").problem ?? "", /^needs ReminderCenter in the environment, which is not public, so a prototype cannot give it$/);
  assert.match(found.of("SealedPanel").problem ?? "", /^needs Sealed in the environment, which has no public initialiser/);
  assert.match(found.of("AlarmPanel").problem ?? "", /^needs AlarmModel in the environment, which uses UNUserNotificationCenter\. Do not create it in a prototype/);
  // The user can still choose them by name, as before.
  for (const name of ["ReminderList", "SealedPanel", "AlarmPanel"]) assert.deepEqual([found.of(name).impossible, found.of(name).needs], [undefined, undefined], name);
  // A view inside it counts too. What has a key has a value of its own, and what the view gives itself is no need.
  assert.deepEqual([found.of("HarvestPanel").needs, found.of("HarvestPanel").problem], ["HarvestStore and Season in the environment", undefined]);
  for (const name of ["KeyedPanel", "ShelfPanel"]) assert.deepEqual([found.of(name).needs, found.of(name).problem], [undefined, undefined], name);
  assert.match(describeOwn(found, found.of("HarvestPanel")) ?? "", /Needs HarvestStore and Season in the environment\. Create it in Setup\.swift with invented data, but read its initialiser first: if it asks for a permission[^\n]*do not create it\. Leave the component out then/);
});

test("code for the other platform does not count, and nobody is asked about a component that this frees", (t) => {
  const code = `
public struct SyncPanel: View {
    #if os(macOS)
    func load() { _ = URLSession.shared }
    #endif
}
public struct AskPanel: View {
    #if ORCHARD_BETA
    func ask() { _ = CNContactStore() }
    #endif
}
public struct FeedPanel: View { func load() { _ = URLSession.shared } }
`;
  const types = ["SyncPanel", "AskPanel", "FeedPanel"].map((name) => ({ name, is: VIEW }));
  const onPhone = compiled(t, code, types);
  const onMac = compiled(t, code, types, mac);
  assert.deepEqual([onPhone.of("SyncPanel").problem, onPhone.of("SyncPanel").unblocked], [undefined, true]);
  assert.match(onMac.of("SyncPanel").problem ?? "", /login \(URLSession\)/);
  assert.match(onPhone.of("FeedPanel").problem ?? "", /login \(URLSession\)/);
  assert.match(onPhone.of("AskPanel").hint ?? "", /whether it uses CNContactStore depends on #if ORCHARD_BETA, and that cannot be decided here/);

  // 0.4.0 said about the first two that they cannot be used, so its record does not name them.
  const choice = { at: "2026-12-30T10:00:00.000Z", use: [], leave: [] };
  assert.deepEqual(compare(onPhone.components, choice).added, []);
  assert.equal(changesSince(onPhone.components, choice, "project"), "");
  assert.match(describeFound(/** @type {any} */ ({ name: "Kit", platform: "swiftui", id: "project" }), onPhone.components, choice), /\[left out\] SyncPanel/);
});

test("a need is certain when one use of it is, whatever the others depend on", (t) => {
  const code = `
public struct TwoPanel: View {
    #if ORCHARD_BETA
    func ask() { _ = CNContactStore() }
    #endif
    func load() { _ = URLSession.shared }
}
public struct TwicePanel: View {
    #if ORCHARD_BETA
    var early: some View { FeedPanel() }
    #endif
    var body: some View { FeedPanel() }
}
public struct RoundaboutPanel: View {
    #if ORCHARD_BETA
    var early: some View { FramePanel() }
    #endif
    var body: some View { FeedPanel() }
}
public struct FramePanel: View { var body: some View { FeedPanel() } }
public struct FeedPanel: View { func load() { _ = URLSession.shared } }
`;
  const found = compiled(t, code, ["TwoPanel", "TwicePanel", "RoundaboutPanel", "FramePanel", "FeedPanel"].map((name) => ({ name, is: VIEW })));
  for (const name of ["TwoPanel", "TwicePanel", "RoundaboutPanel"]) assert.match(found.of(name).problem ?? `only: ${found.of(name).hint}`, /login \(URLSession\)/, name);
});

test("of two components with one name, the same one has the short name as in older choices", () => {
  const symbol = (/** @type {string} */ module) => ({ id: `s:${module}.Row`, module, accessLevel: "public", kind: { identifier: "swift.struct" }, pathComponents: ["Row"], declarationFragments: [] });
  const is = (/** @type {string} */ module, /** @type {string} */ targetFallback) => ({ kind: "conformsTo", source: `s:${module}.Row`, targetFallback });
  const { components } = inventory([symbol("Charts"), symbol("Kit")], [is("Kit", "Swift.Sendable"), is("Charts", VIEW), is("Kit", VIEW)], ["Charts", "Kit"], phone);
  assert.deepEqual(components.map((c) => [c.name, c.place]), [["Kit.Row", "Kit"], ["Row", "Charts"]]);
});

test("widgets are kept apart, and a name of theirs stays free for a prototype", (t) => {
  const found = compiled(t, "public struct HarvestWidget: Widget {}\npublic struct Row: View {}\n", [{ name: "HarvestWidget", is: "SwiftUI.Widget" }, { name: "Row", is: VIEW }]);
  assert.deepEqual(found.widgets, [{ name: "HarvestWidget", place: "OrchardKit" }]);
  // The check refuses a type that has the name of a component.
  assert.deepEqual(found.components.map((c) => c.name), ["Row"]);
});

test("on the Mac, what only a Live Activity uses is not offered", () => {
  const code = `
public struct HarvestLiveView: View { var body: some View { BasketCount(count: 1); SharedIcon() } }
public struct BasketCount: View {}
public struct SharedIcon: View {}
public struct RingView: View {}
public struct UnusedView: View {}
public struct LockScreenCard: View {}
#if os(iOS)
struct HarvestActivity: Widget { var body: some WidgetConfiguration { ActivityConfiguration(for: A.self) { _ in HarvestLiveView() } dynamicIsland: { _ in DynamicIsland {} } } }
#endif
struct RingWidget: Widget { var body: some WidgetConfiguration { StaticConfiguration(kind: "r") { _ in RingView() }.supportedFamilies([.accessoryCircular, .accessoryInline]) } }
struct TodayPage: View { var body: some View { SharedIcon() } }
struct HarvestLiveView_Previews: PreviewProvider { static var previews: some View { HarvestLiveView() } }
// UnusedView() in a comment says nothing.
`;
  const components = ["HarvestLiveView", "BasketCount", "SharedIcon", "RingView", "UnusedView", "LockScreenCard"].map((name) => /** @type {import("../skills/design-prototype/scripts/lib/choices.mjs").Component} */ ({ name, from: "import Kit", params: "()" }));
  markLive(components, [code]);
  assert.deepEqual(components.filter((c) => /only for a Live Activity or a Lock Screen widget/.test(c.problem ?? "")).map((c) => c.name), ["HarvestLiveView", "BasketCount", "RingView"]);
  // A name alone is no proof, so it only gets a remark.
  assert.deepEqual(components.filter((c) => c.hint).map((c) => [c.name, c.problem]), [["LockScreenCard", undefined]]);
});

// ---- The list ----

test("the list groups what cannot be used by reason and place, and counts what is no component", () => {
  const no = (/** @type {string} */ name, /** @type {string} */ place, more = {}) => ({ name, from: `import ${place}`, place, params: "", impossible: true, problem: "not public", ...more });
  const many = Array.from({ length: 30 }, (_, i) => no(`InnerPanel${String(i).padStart(2, "0")}`, "OrchardKit"));
  const found = [
    { name: "BasketRow", from: "import OrchardKit", params: "(name: String)", needs: "HarvestStore in the environment" },
    ...many, no("Bar", "OrchardCharts"), no("LeafShape", "OrchardKit", { part: "shape" }), no("RootShape", "OrchardKit", { part: "shape" }), no("RowDivider", "OrchardKit", { part: "view used only inside another one or its file" }),
    { name: "Feed", from: "import OrchardKit", place: "OrchardKit", params: "()", problem: "needs the app's data, network or login (URLSession)" },
    no("BetaPage", "App/Pages", { problem: "in an app", condition: "#if ORCHARD_BETA" }), no("DayPage", "App/Pages", { problem: "in an app" }),
  ];
  const system = /** @type {any} */ ({ id: "project-swiftui", name: "OrchardKit components", platform: "swiftui" });
  const text = describeFound(system, found, null);
  assert.ok(text.split("\n").every((line) => !line.startsWith("    ") || line.length <= 115), text);
  assert.match(text, /Cannot be used on their own: 34\n {2}1: needs the app's data, network or login \(URLSession\)\n {4}OrchardKit: Feed\n {2}31: not public\n {4}OrchardCharts: Bar\n {4}OrchardKit: InnerPanel00, InnerPanel01,/);
  assert.match(text, /\n {2}2: in an app\n {4}App\/Pages: BetaPage \(only with #if ORCHARD_BETA\), DayPage\n/);
  assert.match(text, /Also not usable, and no components by themselves: 2 shapes, 1 view used only inside another one or its file\. To see them: find project-swiftui --all$/);
  assert.doesNotMatch(text, /LeafShape|RowDivider/);
  assert.match(describeFound(system, found, null, [], true), /by themselves: [^\n]*its file\.\n {2}2 shapes\n {4}OrchardKit: LeafShape, RootShape\n {2}1 view used/);
});

// ---- Ids and names ----

/** A system as 0.3.5 and 0.4.0 wrote it, with its choice and an approved prototype. */
function older(/** @type {import("../skills/design-prototype/scripts/lib/workspace.mjs").Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ platform) {
  const dir = path.join(ws.dir, "systems", id);
  writeJson(path.join(dir, "system.json"), { name: "wt-plum components", platform, kind: "project", sources: [{ dir: "../../../Packages/OrchardKit" }], setup: "Setup.swift", confirm: true, discovered: true });
  writeJson(path.join(dir, "choice.json"), { at: "2026-12-30T10:00:00.000Z", use: ["BasketRow"], leave: ["HarvestPanel"] });
  const name = `old-${platform}`;
  writeJson(path.join(ws.dir, name, "prototype.json"), info({ id: name, platform, system: id }));
  fs.writeFileSync(path.join(ws.dir, name, "Flow.swift"), "struct Flow: View {}\n");
  markChecked(ws, name);
  addReview(ws, name, { verdict: "approved", comments: [], revision: revisionOf(ws, name) });
  return name;
}

for (const [order, first, second] of [["iPhone first", "swiftui", "swiftui-mac"], ["Mac first", "swiftui-mac", "swiftui"]])
  test(`systems of 0.3.5 and 0.4.0 keep their id, name, choice and approvals, ${order}`, (t) => {
    const ws = makeWorkspace(t);
    const both = [["project", first], [`project-${second}`, second]];
    const names = both.map(([id, platform]) => older(ws, id, platform));
    const before = both.map(([id]) => ["system.json", "choice.json"].map((file) => fs.readFileSync(path.join(ws.dir, "systems", id, file), "utf8")));
    for (const [i, [id, platform]] of both.entries()) {
      assert.equal(projectSystem(ws, platform), id);
      const system = readSystem(ws, id);
      assert.equal(system.name, "wt-plum components");
      assert.equal(unconfirmed(ws, system), false);
      const now = ["BasketRow", "HarvestPanel"].map((name) => ({ name, from: "import OrchardKit", params: "()" }));
      assert.equal(changesSince(now, readChoice(ws, id), id), "");
      assert.equal(readPrototype(ws, names[i]).system, id);
      assert.equal(statusOf(readHistory(ws, names[i]), revisionOf(ws, names[i])), "approved");
    }
    assert.deepEqual(both.map(([id]) => ["system.json", "choice.json"].map((file) => fs.readFileSync(path.join(ws.dir, "systems", id, file), "utf8"))), before);
    assert.equal(listSystems(ws).length, 2);
  });

test("a new system has the same id whatever was there before", (t) => {
  const ws = makeWorkspace(t);
  for (const platform of ["swiftui", "swiftui-mac", "web", "mobile"]) assert.equal(projectSystem(ws, platform), `project-${platform}`);
  older(ws, "project", "swiftui-mac");
  assert.equal(projectSystem(ws, "swiftui"), "project-swiftui");
  assert.equal(projectSystem(ws, "web"), "project-web");
});

test("prototypes that are in the repository without their system keep the id they name", (t) => {
  const ws = makeWorkspace(t, { system: "project" });
  assert.equal(projectSystem(ws, "web"), "project");
  assert.equal(projectSystem(ws, "mobile"), "project-mobile");
  // Not one that means something else here.
  older(ws, "project", "swiftui");
  assert.equal(projectSystem(ws, "web"), "project-web");
});

test("a git worktree has the name of its repository, whatever its folder is called", (t) => {
  const ws = makeWorkspace(t);
  const main = path.join(ws.project, "orchard");
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@localhost", "-C", main, ...args], { stdio: "ignore" });
  fs.mkdirSync(main);
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "start");
  git("worktree", "add", "-q", path.join(ws.project, "plum"));
  assert.deepEqual(["orchard", "plum"].map((name) => folderName(workspaceAt(path.join(ws.project, name)))), ["orchard", "orchard"]);
  assert.equal(folderName(ws), path.basename(ws.project));
});

test("a choice made now names everything it could have been about", (t) => {
  const ws = makeWorkspace(t);
  older(ws, "project", "swiftui");
  const freed = { name: "SyncPanel", from: "import OrchardKit", params: "()", unblocked: true };
  assert.deepEqual(saveChoice(ws, readSystem(ws, "project"), [{ name: "BasketRow", from: "import OrchardKit", params: "()" }, freed], { names: ["SyncPanel"] }).use, ["BasketRow", "SyncPanel"]);
});

test("a component that older versions held back is new for a choice made now, and not for theirs", (t) => {
  const ws = makeWorkspace(t);
  older(ws, "project", "swiftui");
  const system = readSystem(ws, "project");
  const basket = { name: "BasketRow", from: "import OrchardKit", params: "()" };
  // With a service inside an #if for the other platform.
  const freed = { name: "SyncPanel", from: "import OrchardKit", params: "()", unblocked: true };
  const asked = () => [/^New in the project[^\n]*: SyncPanel\./m.test(changesSince([basket, freed], readChoice(ws, "project"), "project")), /\[new\] +SyncPanel/.test(describeFound(system, [basket, freed], readChoice(ws, "project")))];

  assert.deepEqual(asked(), [false, false], "their list said that it cannot be used");
  // A component from an approved prototype is added without asking about the others, so it stays their choice.
  allowApproved(ws, system, "YieldChart");
  assert.deepEqual(asked(), [false, false]);

  saveChoice(ws, system, [basket], { names: ["BasketRow"] });
  assert.deepEqual(asked(), [true, true], "the project added it after the choice");
  allowApproved(ws, system, "YieldChart");
  assert.deepEqual(asked(), [true, true]);
  saveChoice(ws, system, [basket, freed], { names: [], none: true });
  assert.deepEqual(asked(), [false, false], "the user was asked");
});

// ---- The files of the skill ----

test("no file of the skill has a whitespace error, which would fail a project that commits it", () => {
  const repo = fileURLToPath(new URL("../", import.meta.url));
  // The empty tree, which git knows without having it: so every line counts, not only what changed.
  const empty = execFileSync("git", ["hash-object", "-t", "tree", "--stdin"], { cwd: repo, input: "", encoding: "utf8" }).trim();
  execFileSync("git", ["-c", "core.whitespace=", "diff", "--check", empty, "--", "skills"], { cwd: repo, encoding: "utf8" });
});

test("comments and strings say nothing about conditions", () => {
  assert.equal(codeFor('let a = "#if os(macOS)" // #else\n/*\n#if os(macOS)\n*/\nstruct A: View {}\n', phone).code.includes("struct A"), true);
  assert.equal(codeOnly("x").length, 1);
});

test("a quote inside a string or a comment does not hide the code after it", (t) => {
  const code = String.raw`
public struct QuotePanel: View {
    var body: some View { Button("Say \"hi") { print("x") } } // 5" wide
    @Environment(HarvestStore.self) var store
    func load() { _ = URLSession.shared }
}
public struct AlarmPanel: View {
    @Environment(AlarmModel.self) var alarm
}
public final class HarvestStore {}
public final class AlarmModel {
    func greet() { if true { say("Say \"hi") { print("x") } } }
    func ask() { UNUserNotificationCenter.current() }
}
`;
  const found = compiled(t, code, [
    { name: "QuotePanel", is: VIEW, reads: [["store", "HarvestStore"]] },
    { name: "AlarmPanel", is: VIEW, reads: [["alarm", "AlarmModel"]] },
    { name: "HarvestStore", ...MODEL },
    { name: "AlarmModel", ...MODEL },
  ]);
  assert.equal(found.of("QuotePanel").needs, "HarvestStore in the environment");
  assert.match(found.of("QuotePanel").problem ?? "", /login \(URLSession\)/);
  assert.match(found.of("AlarmPanel").problem ?? "", /which uses UNUserNotificationCenter/);
  const clean = codeOnly(code);
  assert.equal(codeOnly(clean), clean, "cleaning twice changes nothing");
  assert.deepEqual(clean.split("\n").map((line) => line.length), code.split("\n").map((line) => line.length));
});

test("a package that is not there is a reason and does not stop the search", async (t) => {
  const { project } = makeWorkspace(t);
  const found = await readPackage(path.join(project, "SharedUI"));
  assert.equal(found.name, "SharedUI");
  assert.match(found.problem ?? "", /^its Package\.swift cannot be read \(/);
});

test("many small folders are not counted as nothing", { skip: process.platform === "win32" }, (t) => {
  const { project } = makeWorkspace(t);
  const file = path.join(project, "app");
  fs.writeFileSync(file, "x".repeat(400 * 1024));
  const size = megabytes(file);
  assert.ok(size > 0.3 && size < 0.5, `${size} MB`);
  assert.equal(inWords(size), "1 MB");
});

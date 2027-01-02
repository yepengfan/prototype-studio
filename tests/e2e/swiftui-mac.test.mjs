// Mac prototypes with real Xcode, on throwaway copies: the example, a bench with every
// kind of control, walks that must fail, and the project's own packages. While walks run,
// a small program watches the desktop, because nobody may notice them.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const skill = path.join(repo, "skills/design-prototype");
const fixtures = path.join(repo, "tests/e2e/mac");
const can = process.platform === "darwin" && spawnSync("xcodebuild", ["-version"]).status === 0 && Number(execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).split(".")[0]) >= 26;
const shots = process.env.PROTO_E2E_SHOTS;
const SETS = ["light-small", "dark-small", "light-large", "dark-large"];

describe("SwiftUI for the Mac", { skip: !can && "needs a Mac with macOS 26 and Xcode", concurrency: 1 }, () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-mac-"));
  const project = path.join(root, "project");
  const work = path.join(project, ".prototypes");
  const home = path.join(root, "home");
  // Reached through a link, as on a Mac whose caches lie on another disk.
  // With a simulator name of its own: storage --clean --shared at the end would remove the one that everybody uses.
  const env = { ...process.env, PROTO_SWIFTUI_HOME: path.join(root, "linked-home"), PROTO_SIMULATOR_NAME: `design-prototype (mac test ${process.pid})` };
  /** Watches for dialogs of macOS from the first test to the last. @type {import("node:child_process").ChildProcessByStdio<import("node:stream").Writable, null, null>} */
  let guard;
  /** @param {string} at @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
  const protoOf = (at, ...args) => new Promise((resolve) => execFile(process.execPath, [path.join(at, "scripts/proto.mjs"), ...args, "--project", project], { env, maxBuffer: 1e8 }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
  const proto = (/** @type {string[]} */ ...args) => protoOf(skill, ...args);
  /** Run with some files of the project replaced, and put them back. */
  const replaced = async (/** @type {Record<string, string>} */ files, /** @type {string[]} */ ...args) => {
    const old = Object.keys(files).map((at) => /** @type {const} */ ([path.join(work, at), fs.readFileSync(path.join(work, at), "utf8")]));
    for (const [at, text] of Object.entries(files)) fs.writeFileSync(path.join(work, at), text);
    try {
      return await proto(...args);
    } finally {
      for (const [at, text] of old) fs.writeFileSync(at, text);
    }
  };
  const read = (/** @type {string} */ at) => fs.readFileSync(path.join(work, at), "utf8");
  const wrong = (/** @type {string} */ name) => fs.readFileSync(path.join(fixtures, name), "utf8");
  const copies = () => execFileSync("ps", ["-axww", "-o", "command="], { encoding: "utf8" }).split("\n").filter((line) => line.startsWith(home));

  /** Run while somebody watches the desktop, who must not notice anything. */
  const unnoticed = async (/** @type {string[]} */ ...args) => {
    const report = path.join(root, "desktop.json");
    const watch = spawn(path.join(root, "desktop"), ["Prototype", report], { stdio: ["pipe", "inherit", "inherit"] });
    const result = await proto(...args);
    watch.stdin.end();
    await once(watch, "exit");
    const desktop = JSON.parse(fs.readFileSync(report, "utf8"));
    console.log(`desktop during "${args.join(" ")}":`, JSON.stringify(desktop));
    return { ...result, quiet() {
      assert.ok(desktop.belowWallpaper > 100, "the watcher saw no window of the prototype at all");
      assert.deepEqual(desktop.systemDialogs, [], "macOS asked the user for something");
      assert.equal(desktop.prototypeInFront, 0, "the prototype came to the front");
      assert.equal(desktop.aboveWallpaper, 0, "a window of the prototype could be seen");
      // On a Mac somebody works on, the pointer moves anyway.
      if (process.env.CI) assert.equal(desktop.pointerMoved, 0, "the pointer moved");
    } };
  };

  before(() => {
    fs.mkdirSync(home);
    fs.symlinkSync(home, path.join(root, "linked-home"));
    for (const source of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/calendar"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
      const target = path.join(project, path.relative("examples/calendar", source));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(repo, source), target);
    }
    for (const id of ["bench", "ledger"]) fs.cpSync(path.join(fixtures, id), path.join(work, id), { recursive: true });
    execFileSync("swiftc", ["-O", path.join(fixtures, "desktop.swift"), "-o", path.join(root, "desktop")]);
    guard = spawn(path.join(root, "desktop"), ["Prototype", path.join(root, "dialogs.json")], { stdio: ["pipe", "inherit", "inherit"] });
  });
  after(async () => {
    guard.stdin.end();
    await once(guard, "exit");
    const { systemDialogs, samples } = JSON.parse(fs.readFileSync(path.join(root, "dialogs.json"), "utf8"));
    console.log(`dialogs of macOS during all tests: ${systemDialogs.length}, looked ${samples} times`);
    await proto("storage", "--clean", "--shared");
    const left = copies();
    fs.rmSync(root, { recursive: true, force: true });
    assert.deepEqual(left, [], "a prototype is still running");
    assert.deepEqual(systemDialogs, [], "macOS asked the user for something");
  });

  test("the full check covers small and large windows in light and dark, and nobody notices it", async () => {
    const { code, out, quiet } = await unnoticed("check", "calendar");
    if (shots && fs.existsSync(path.join(work, "calendar/screens"))) fs.cpSync(path.join(work, "calendar/screens"), path.join(shots, "calendar"), { recursive: true });
    if (shots && code) fs.cpSync(path.join(work, ".cache/calendar/walk"), path.join(shots, "failed"), { recursive: true });
    assert.equal(code, 0, out);
    assert.match(out, /"calendar" is in the collection \(pending\)/);
    quiet();

    const { sets } = JSON.parse(read("calendar/screens/walk.json"));
    assert.deepEqual(Object.keys(sets), SETS);
    for (const [set, { size, screens }] of Object.entries(sets)) {
      assert.deepEqual(size, set.endsWith("small") ? [1012, 712] : [1552, 1012], set);
      for (const image of ["month", "month--event", "month--menu", "month--jump", "month--added", "month--search", "month--empty", "week", "week--moved", "+MonthGrid", "+WeekGrid", "editor", "editor--error", "totals", "settings", "settings--alerts"]) assert.ok(screens.some((/** @type {any} */ s) => s.image === image), `${set} lacks ${image}`);
      for (const { image } of screens) assert.ok(fs.statSync(path.join(work, `calendar/screens/${set}/${image}.avif`)).size > 5000, `${set}/${image}`);
      const actions = screens.flatMap((/** @type {any} */ s) => s.actions);
      for (const kind of ["tap", "type", "shortcut", "rightClick", "drag", ...(set.endsWith("small") ? ["scroll"] : [])]) assert.ok(actions.some((/** @type {any} */ a) => a.kind === kind), `${set} has no ${kind}`);
      // As wide as the window, and as high as they need: no display is that high.
      const [month, week] = ["+MonthGrid", "+WeekGrid"].map((image) => screens.find((/** @type {any} */ s) => s.image === image).size);
      for (const sheet of [month, week]) assert.equal(sheet[0], set.endsWith("small") ? 900 : 1440, set);
      assert.ok(month[1] > 1900 && month[1] < 2200, `${set}: ${month}`);
      assert.ok(week[1] > 1200 && week[1] < 2200, `${set}: ${week}`);
    }
    // Not on the sheet and the windows that open over it.
    assert.deepEqual(JSON.parse(read("calendar/screens/components.json")), { MonthGrid: ["month", "month--event", "month--added", "month--jump", "month--menu", "month--search"], WeekGrid: ["week", "week--evening", "week--moved"] });
  });

  test("every kind of control works in both sizes: alerts, submenus, rows, long tables, steppers, text, scrolling, keys, dragging", async () => {
    const { code, out, quiet } = await unnoticed("check", "bench");
    if (shots) fs.cpSync(path.join(work, ".cache/bench"), path.join(shots, "bench"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 0, out);
    quiet();
    assert.doesNotMatch(out, /PlanPage\.swift:\d+ {2}handmade: (Nothing in Walk|A drag|A gesture)/);

    const { sets } = JSON.parse(read("bench/screens/walk.json"));
    const days = SETS.map((set) => {
      const { screens } = sets[set];
      const [first, , , , onto] = screens.flatMap((/** @type {any} */ s) => s.actions).filter((/** @type {any} */ a) => a.kind === "drag");
      const [before, held] = ["plan", "plan--moving"].map((image) => screens.find((/** @type {any} */ s) => s.image === image));
      // From the page to the picture with the button still down, and on to the result.
      assert.equal(screens[before.actions.find((/** @type {any} */ a) => a.kind === "drag").to].image, "plan--moving", set);
      assert.equal(screens[held.actions.find((/** @type {any} */ a) => a.kind === "drop").to].image, "plan--moved", set);
      assert.equal(first.label, "Varnish the oak, Tue 13 10:00");
      assert.equal(onto.goal, "Closing day, Thu 15 8:30");
      return first.end[0] - first.frame[0] - first.frame[2] / 2;
    });
    assert.ok(days[2] > days[0] * 1.5, `two days are as wide in the large window as in the small one: ${days}`);
  });

  test("further sizes, a state only in light, popovers beside the window and commands of the menu bar", async () => {
    const { code, out, quiet } = await unnoticed("check", "ledger");
    if (shots) fs.cpSync(path.join(work, ".cache/ledger"), path.join(shots, "ledger"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 0, out);
    quiet();
    const { sets } = JSON.parse(read("ledger/screens/walk.json"));
    assert.deepEqual(Object.keys(sets), [...SETS, "light-480x320", "dark-480x320", "light-1920x1080", "dark-1920x1080"]);
    // It shows only in popovers, which are windows of their own.
    assert.deepEqual(JSON.parse(read("ledger/screens/components.json")), { Panel: ["ledger--side", "ledger--bottom", "ledger--right"] });
    const windows = /** @type {Record<string, number[]>} */ ({ small: [900, 600], large: [1440, 900] });
    for (const [set, { size, screens }] of Object.entries(sets)) {
      const [look, name] = set.split("-");
      const images = screens.map((/** @type {any} */ s) => s.image);
      for (const image of ["ledger", "ledger--side", "ledger--right", "ledger--made"]) assert.ok(images.includes(image), `${set} lacks ${image}`);
      assert.equal(images.includes("ledger--bottom"), look === "light", set);
      const [width, height] = windows[name] ?? name.split("x").map(Number);
      assert.ok(size[0] >= width + 112 && size[1] >= height + 112, `${set}: ${size}`);
      // Popovers beside the smallest window make room for themselves; beside a larger one, a small display has none and
      // macOS opens them inside. Nothing that was clicked is outside the picture.
      if (set === "light-480x320") assert.ok(size[0] > width + 112 + 60 && size[1] > height + 112 + 60, `the popover is cut off: ${size}`);
      const actions = screens.flatMap((/** @type {any} */ s) => s.actions);
      for (const { frame, label } of actions) if (frame) assert.ok(frame[0] >= 0 && frame[1] >= 0 && frame[0] + frame[2] <= size[0] && frame[1] + frame[3] <= size[1], `${set}: ${label} at ${frame} of ${size}`);
      assert.deepEqual(actions.filter((/** @type {any} */ a) => a.kind === "command").map((/** @type {any} */ a) => a.label), ["Entry > Mark as Paid", "Entry > Export > As Table", "Entry > Show Totals"]);
    }
    const wrongly = await replaced({ "ledger/Walk.swift": wrong("wrong-ledger.swift") }, "check", "ledger", "--light");
    assert.equal(wrongly.code, 1, wrongly.out);
    for (const reason of ['the command "Entry > Never" is disabled', 'no command named "Burn the Book" in the menu bar. The prototype has: "File > New Entry", "Entry > Mark as Paid"', '"Edit > Copy" is a command of macOS and not of the prototype']) assert.ok(wrongly.out.includes(reason), `${reason}\n\n${wrongly.out}`);
  });

  test("eight wrong walks fail, each with its reason", async () => {
    const flow = read("calendar/Flow.swift")
      .replace('.navigationTitle("October 2026")', '.overlay { if Prototype.state == "covered" { Color.clear.contentShape(Rectangle()).onTapGesture {} } }\n$&')
      .replace('.keyboardShortcut("n")', '$&.disabled(Prototype.state == "locked")');
    const { code, out } = await replaced({ "calendar/Flow.swift": flow, "calendar/Walk.swift": wrong("wrong-calendar.swift") }, "check", "calendar", "--light");
    assert.equal(code, 1, out);
    for (const reason of [
      'expected page "month", but the app shows "week"',
      '"Totals" is blocked by an open sheet',
      '"Wed" is on the screen, but it is not a real control',
      'no control named "Export"',
      'no control named "Print"',
      '"Add event" is disabled',
      'never saw "Leave time for notes"',
      '"Event title" is still on the screen',
    ]) assert.ok(out.includes(reason), `${reason}\n\n${out}`);
  });

  test("what belongs to macOS is refused, and other mistakes are named", async () => {
    const { code, out } = await replaced({ "bench/Walk.swift": wrong("wrong-bench.swift") }, "check", "bench", "--light");
    assert.equal(code, 1, out);
    for (const reason of [
      "this opens an open panel",
      "this opens a save panel",
      "this opens a link in another app",
      "this opens the print panel",
      "this opens full screen",
      "Fatal error: on purpose",
      '"Level" is a slider, and a walk cannot move one',
      '"Only a text" is on the screen, but it is not a real control',
      '"Arrange" opens a menu. Use walk.menu("Arrange")',
      '"Empty the shelf" opened no menu',
      "nothing reacts to the shortcut ⌘J",
      "this area cannot scroll further down",
      '"Board" fits several controls',
      'dragging "Closing day, Thu 15 8:30" changed nothing',
      "this begins a drag that macOS itself carries out",
      'the drag of "Glue the frame, Mon 12 9:00" ends outside the window, 3000 points to the right',
      "the mouse button is still down here",
      'nothing named "Sand the table"',
      "nothing reacts to the key Esc",
      "the keyboard of this Mac has no key for ✓",
    ]) assert.ok(out.includes(reason), `${reason}\n\n${out}`);
    // The walk scrolled to look for it, so the screen at the end is not the one the step began on.
    const pictures = /are not visible at the same time in this window[^\n]*\n {4}Screenshot as the step began, before the walk scrolled: (.+)\n {4}Screenshot when it gave up, after scrolling: (.+)\n/.exec(out);
    assert.ok(pictures, out);
    if (shots) for (const picture of pictures.slice(1)) fs.cpSync(picture, path.join(shots, path.basename(picture)));
    assert.notDeepEqual(fs.readFileSync(pictures[1]), fs.readFileSync(pictures[2]));
    assert.equal(out.match(/before the walk scrolled/g)?.length, 1, out);
  });

  test("no check of the prototype's own ends in a pass, and each says what to write instead", async () => {
    const walk = (/** @type {string} */ body, extra = "") => ({ "bench/Walk.swift": `import SwiftUI\n${extra}\nnonisolated struct Empty: Error {}\nnonisolated func walk(_ walk: Walk) throws {\n    try walk.page("tools")\n${body}\n}\n` });
    const wrong = async (/** @type {Record<string, string>} */ files, /** @type {RegExp} */ reason) => {
      const { code, out } = await replaced(files, "check", "bench", "--light");
      assert.equal(code, 1, out);
      assert.match(out, reason);
      assert.match(out, /Write try walk\.see\("text"\) or try walk\.gone\("text"\)/);
    };
    await wrong(walk('    XCTAssertTrue(false, "the shelf is full")', "import XCTest"), /Walk\.swift:6 {2}walk: A Mac walk runs inside the app, not as a test/);
    await wrong(walk("    #expect(1 == 2)", "import Testing"), /Walk\.swift:6 {2}walk: A Mac walk runs inside the app, not as a test/);
    await wrong(walk('    assert(1 == 2, "the shelf is full")'), /Walk\.swift:6 {2}walk: Walk\.swift stopped with: Assertion failed: the shelf is full/);
    await wrong(walk('    precondition(1 == 2, "the shelf is full")'), /Walk\.swift:6 {2}walk: Walk\.swift stopped with: Precondition failed: the shelf is full/);
    await wrong(walk("    throw Empty()"), /walk: Walk\.swift stopped with: Empty\(\)/);
    // True only while the restarts are looked for: what follows the restart was never walked, and it passed.
    await wrong(walk('    if Desk.setting("walk-plan") != nil { throw Empty() }\n    try walk.restart()\n    try walk.see("Never there")'), /walk: Walk\.swift stopped with: Empty\(\)/);
  });

  test("components and their availability are those of the Mac", async () => {
    const { code, out } = await proto("components", "apple-mac", "Table", "HSplitView", "Button", "navigationBarTitleDisplayMode");
    assert.equal(code, 0, out);
    for (const name of ["Table", "HSplitView", "Button"]) assert.match(out, new RegExp(`^${name} {2}\\(Apple\\)`, "m"));
    assert.match(out, /navigationBarTitleDisplayMode: NOT IN THIS SYSTEM/);
  });

  test("a package works if it builds, whatever it declares; one that needs UIKit is explained", async () => {
    const add = (/** @type {string} */ name, /** @type {string} */ platforms, /** @type {string} */ code) => {
      const dir = path.join(project, "Packages", name);
      fs.mkdirSync(path.join(dir, "Sources", name), { recursive: true });
      fs.writeFileSync(path.join(dir, "Package.swift"), `// swift-tools-version: 6.0\nimport PackageDescription\nlet package = Package(name: "${name}", platforms: [${platforms}], products: [.library(name: "${name}", targets: ["${name}"])], targets: [.target(name: "${name}")])\n`);
      fs.writeFileSync(path.join(dir, "Sources", name, `${name}.swift`), code);
    };
    // Declares iPhone only, but nothing in it is.
    add("PlainKit", ".iOS(.v18)", "import SwiftUI\n\npublic struct PriceTag: View {\n    let price: Int\n    public init(price: Int) { self.price = price }\n    public var body: some View { Text(verbatim: \"Price \\(price)\") }\n}\n");
    // What the compiler lists: models that are optional, not public or only for one platform, widgets and Live Activities.
    fs.copyFileSync(path.join(fixtures, "Kinds.swift"), path.join(project, "Packages/PlainKit/Sources/PlainKit/Kinds.swift"));
    add("DeskKit", ".macOS(.v15)", "import AppKit\nimport SwiftUI\n\npublic struct Gauge2: NSViewRepresentable {\n    public init() {}\n    public func makeNSView(context: Context) -> NSLevelIndicator { NSLevelIndicator() }\n    public func updateNSView(_ view: NSLevelIndicator, context: Context) {}\n}\n");
    add("TouchKit", ".iOS(.v18)", "import SwiftUI\nimport UIKit\n\npublic struct TouchCard: View {\n    public init() {}\n    public var body: some View { Color(uiColor: UIColor.systemBackground) }\n}\n");
    try {
      const { code, out } = await proto("find", "--platform", "swiftui-mac");
      assert.equal(code, 0, out);
      assert.match(out, /PriceTag/);
      assert.match(out, /Gauge2/);
      assert.match(out, /TouchKit[^\n]*its code needs UIKit, so it works on iPhone only/);
      assert.match(out, /only for a Live Activity or a Lock Screen widget[^\n]*\n {4}PlainKit: PriceLive\n/);
      assert.match(out, /Widgets are left out: PriceWidget \(PlainKit\)\./);
      assert.match(out, /DockPanel\(\)\n +needs DockModel in the environment\n/);
      assert.match(out, /needs Tide in the environment, which is not public[^\n]*\n {4}PlainKit: TidePanel\n/);
      assert.doesNotMatch(out, /OnlyPhone|PhoneModel/);
      assert.match(out, /This took \d+ seconds\. It keeps [\d.]+ [MG]B of build files/);
      const { name } = JSON.parse(read("systems/project-swiftui-mac/system.json"));
      assert.equal(name, "DeskKit, PlainKit and TouchKit components");
      // Looking is possible before the choice, and using is not.
      const look = await proto("components", "project-swiftui-mac", "PriceTag", "OptionalPanel", "PriceWidget");
      assert.match(look.out, /^The user has not chosen yet[\s\S]*PriceTag\(price: Int\)[\s\S]*Works without Tide in the environment[\s\S]*PriceWidget: a widget/);
      assert.match((await proto("create", "early", "--platform", "swiftui-mac", "--system", "project-swiftui-mac")).out, /has not chosen/);
      assert.equal((await proto("confirm", "project-swiftui-mac", "--all")).code, 0);
      const made = await proto("create", "shop", "--name", "Shop", "--platform", "swiftui-mac", "--system", "project-swiftui-mac");
      assert.equal(made.code, 0, made.out);
      const page = path.join(work, "shop/Pages/HomePage.swift");
      fs.writeFileSync(page, 'import PlainKit\nimport SwiftUI\n\nstruct HomePage: View {\n    var body: some View { PriceTag(price: 5).prototypePage("home") }\n}\n');
      const good = await proto("check", "shop", "--light");
      assert.equal(good.code, 0, good.out);
      fs.writeFileSync(page, 'import SwiftUI\nimport TouchKit\n\nstruct HomePage: View {\n    var body: some View { TouchCard().prototypePage("home") }\n}\n');
      const bad = await proto("check", "shop", "--static");
      assert.equal(bad.code, 1, bad.out);
      assert.match(bad.out, /The project has the package TouchKit, but it cannot be used here: its code needs UIKit/);
    } finally {
      for (const at of ["shop", "systems/project-swiftui-mac"]) fs.rmSync(path.join(work, at), { recursive: true, force: true });
      fs.rmSync(path.join(project, "Packages"), { recursive: true, force: true });
    }
  });

  // It tries everything that brings up a dialog of macOS. Should the fence ever fail, nobody is disturbed there.
  test("what macOS would ask the user about fails quietly in a walk, and is named in a prototype", { skip: !process.env.CI && "provokes requests for permissions; only on CI" }, async () => {
    fs.cpSync(path.join(fixtures, "NosyKit"), path.join(project, "Packages/NosyKit"), { recursive: true });
    try {
      const found = await proto("find", "--platform", "swiftui-mac");
      assert.equal(found.code, 0, found.out);
      // Not with --all: find says that it needs the network.
      assert.match(found.out, /network or login[\s\S]*Nosy|Nosy[\s\S]*network or login/);
      assert.equal((await proto("confirm", "project-swiftui-mac", "Nosy")).code, 0);
      const made = await proto("create", "nosy", "--name", "Nosy", "--platform", "swiftui-mac", "--system", "project-swiftui-mac");
      assert.equal(made.code, 0, made.out);
      const page = path.join(work, "nosy/Pages/HomePage.swift");
      fs.writeFileSync(page, 'import NosyKit\nimport SwiftUI\n\nstruct HomePage: View {\n    var body: some View { Nosy().frame(minWidth: 300, minHeight: 200).prototypePage("home") }\n}\n');
      fs.writeFileSync(path.join(work, "nosy/Walk.swift"), `import SwiftUI\n\nnonisolated func walk(_ walk: Walk) throws {\n${["Folder", "Devices", "Network"].map((what) => `    try walk.see("${what}: refused")\n`).join("")}    try walk.page("home")\n}\n`);
      const walked = await proto("check", "nosy", "--light");
      assert.equal(walked.code, 0, walked.out);
      fs.writeFileSync(page, 'import Network\nimport SwiftUI\nimport UserNotifications\n\nstruct HomePage: View {\n    var body: some View {\n        Button("Ask") { UNUserNotificationCenter.current().requestAuthorization { _, _ in } }\n        Button("Print") { NSPrintPanel().runModal() }.prototypePage("home")\n    }\n}\n');
      const named = await proto("check", "nosy", "--static");
      assert.equal(named.code, 1, named.out);
      assert.match(named.out, /HomePage\.swift:1 {2}not-in-a-walk: A walk has no network/);
      assert.match(named.out, /HomePage\.swift:7 {2}not-in-a-walk: This makes macOS ask the user for a permission/);
      assert.match(named.out, /HomePage\.swift:8 {2}not-in-a-walk: The print panel belongs to macOS/);
    } finally {
      for (const at of ["nosy", "systems/project-swiftui-mac"]) fs.rmSync(path.join(work, at), { recursive: true, force: true });
      fs.rmSync(path.join(project, "Packages"), { recursive: true, force: true });
    }
  });

  test("the app is not opened when it cannot be the version in the pictures, or during a walk", async () => {
    const kept = path.join(home, "open");
    fs.renameSync(kept, `${kept}-away`);
    try {
      const text = read("calendar/Data.swift");
      const { code, out } = await replaced({ "calendar/Data.swift": `${text}\n// Changed after the check.\n` }, "open", "calendar");
      assert.equal(code, 2, out);
      assert.match(out, /changed after the pictures were taken/);
      // Whoever holds this lock is walking.
      const holder = spawn(process.execPath, ["--input-type=module", "-e", `import { tryLock } from ${JSON.stringify(path.join(skill, "scripts/runners/swiftui/tools.mjs"))}; await tryLock("mac-walk"); console.log("held"); setInterval(() => {}, 1000);`], { env, stdio: ["ignore", "pipe", "inherit"] });
      await once(/** @type {import("node:stream").Readable} */ (holder.stdout), "data");
      const busy = await proto("open", "calendar");
      holder.kill();
      await once(holder, "exit");
      assert.equal(busy.code, 2, busy.out);
      assert.match(busy.out, /being checked right now/);
      assert.deepEqual(copies(), []);
    } finally {
      fs.rmSync(kept, { recursive: true, force: true });
      fs.renameSync(`${kept}-away`, kept);
    }
  });

  // It shows a window, so not on a Mac where somebody is working.
  test("the app opens in front once, in the version of the pictures and the size it asks for", { skip: !process.env.CI && "shows a window; only on CI" }, async () => {
    const report = path.join(root, "opened.json");
    // Opened as an app, it has the name of the prototype.
    const watch = spawn(path.join(root, "desktop"), ["Calendar", report], { stdio: ["pipe", "pipe", "inherit"] });
    let shown = false;
    watch.stdout.once("data", () => (shown = true));
    const info = JSON.stringify({ ...JSON.parse(read("calendar/prototype.json")), window: "900x640" });
    const first = await replaced({ "calendar/Data.swift": `${read("calendar/Data.swift")}\nthis does not even compile\n`, "calendar/prototype.json": info }, "open", "calendar");
    assert.equal(first.code, 0, first.out);
    // The first start of an app takes a slow machine many seconds.
    for (let i = 0; i < 120 && !shown; i++) await new Promise((resolve) => setTimeout(resolve, 1000));
    await new Promise((resolve) => setTimeout(resolve, 2000));
    watch.stdin.end();
    await once(watch, "exit");
    assert.ok(JSON.parse(fs.readFileSync(report, "utf8")).sizes.includes("900x640"), fs.readFileSync(report, "utf8"));
    const pids = () => execFileSync("pgrep", ["-f", `${home}/open/`], { encoding: "utf8" }).trim();
    const one = pids();
    assert.match(one, /^\d+$/);
    assert.equal((await proto("open", "calendar")).code, 0);
    assert.equal(pids(), one, "opened a second copy");
    process.kill(Number(one));
    fs.rmSync(path.join(home, "open"), { recursive: true });
    const again = await proto("open", "calendar");
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /built again from the same files/);
    process.kill(Number(pids()));
  });

  test("an action a Mac walk does not have is explained by the compiler", async () => {
    const { code, out } = await replaced({ "bench/Walk.swift": read("bench/Walk.swift").replace('try walk.click("Stock")', 'try walk.hover("Stock")') }, "check", "bench", "--static");
    assert.equal(code, 1, out);
    assert.match(out, /Walk\.swift:\d+ {2}compiler: 'hover' is unavailable: A Mac walk cannot hover\. The user can, with Open the app/);
  });

  test("if macOS lacks a method the walk needs, it says which one and shows nothing", async () => {
    const other = path.join(root, "skill");
    fs.cpSync(skill, other, { recursive: true });
    const desk = path.join(other, "template/swiftui/mac/Desk.swift");
    const text = fs.readFileSync(desk, "utf8");
    assert.ok(text.includes('"_setHasActiveAppearance:"'));
    fs.writeFileSync(desk, text.replace('"_setHasActiveAppearance:"', '"_setHasActiveAppearanceGone:"'));
    const screens = path.join(work, "calendar/screens/walk.json");
    const before = fs.existsSync(screens) && fs.readFileSync(screens, "utf8");
    const { code, out } = await protoOf(other, "check", "calendar");
    assert.equal(code, 2, out);
    assert.match(out, /This macOS \([\d.]+\) lacks something that Mac prototypes need[^\n]*\n {2}NSWindow _setHasActiveAppearanceGone:\n/);
    assert.equal(fs.existsSync(screens) && fs.readFileSync(screens, "utf8"), before, "pictures were published");
  });
});

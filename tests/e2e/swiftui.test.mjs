// The SwiftUI example with real Xcode and a real simulator, on a throwaway copy.
// It uses a simulator and build folder of its own, and removes them.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { listFiles } from "../../skills/design-prototype/scripts/lib/workspace.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const cli = path.join(repo, "skills/design-prototype/scripts/proto.mjs");
const xcode = process.platform === "darwin" && spawnSync("xcodebuild", ["-version"]).status === 0;
const shots = process.env.PROTO_E2E_SHOTS;
/** It brings a window to the front, so not on a Mac where somebody is working, unless they ask for it. */
const mayShow = process.env.CI || process.env.PROTO_E2E_OPEN;
const tools = path.join(repo, "skills/design-prototype/scripts/runners/swiftui");
const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("SwiftUI", { skip: !xcode && "needs a Mac with Xcode", concurrency: 1 }, () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-swiftui-"));
  const project = path.join(root, "garden");
  const name = `design-prototype (test ${process.pid})`;
  const env = { ...process.env, PROTO_SWIFTUI_HOME: path.join(root, "home"), PROTO_SIMULATOR_NAME: name };
  const file = (/** @type {string} */ at) => path.join(project, ".prototypes/watering", at);
  /** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
  const proto = (...args) => new Promise((resolve) => execFile(process.execPath, [cli, ...args, "--project", project], { env, maxBuffer: 1e8 }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
  /** Run with some text of a file replaced, and put it back. */
  const changed = async (/** @type {string} */ at, /** @type {string} */ from, /** @type {string} */ to, /** @type {string[]} */ ...args) => {
    const text = fs.readFileSync(file(at), "utf8");
    assert.ok(text.includes(from), `${at} has no ${from}`);
    fs.writeFileSync(file(at), text.replace(from, to));
    try {
      return await proto(...args);
    } finally {
      fs.writeFileSync(file(at), text);
    }
  };
  /** Everything in the project outside .prototypes, as content hashes. */
  const project_ = () => listFiles(project).filter((f) => !f.includes("/.prototypes/")).map((f) => `${path.relative(project, f)} ${createHash("sha256").update(fs.readFileSync(f)).digest("hex")}`).sort();
  /** Other work on this Mac may change its own simulators meanwhile, so only look at these two. */
  const bystander = `${name} bystander`;
  const simulators = () => execFileSync("xcrun", ["simctl", "list", "devices"], { encoding: "utf8" }).split("\n").map((line) => line.trim());
  const simulator = (/** @type {string} */ called) => simulators().filter((line) => line.startsWith(`${called} (`) && !line.startsWith(`${called} bystander`));
  /** @type {string[]} */
  let untouched;
  /** @type {string[]} */
  let other;

  before(() => {
    for (const source of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/garden"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
      const target = path.join(project, path.relative("examples/garden", source));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(repo, source), target);
    }
    untouched = project_();
    const { devicetypes } = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devicetypes", "-j"], { encoding: "utf8" }));
    const model = (/** @type {any} */ d) => Number(/^iPhone (\d+) Pro$/.exec(d.name)?.[1] ?? 0);
    const phone = devicetypes.reduce((/** @type {any} */ a, /** @type {any} */ b) => (model(b) > model(a) ? b : a));
    execFileSync("xcrun", ["simctl", "create", bystander, phone.identifier]);
    other = simulator(bystander);
    assert.equal(other.length, 1);
  });
  after(async () => {
    await proto("storage", "--clean");
    spawnSync("xcrun", ["simctl", "delete", bystander]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("a simulator with our name that the skill did not make is neither used nor deleted", async () => {
    const { devicetypes } = JSON.parse(execFileSync("xcrun", ["simctl", "list", "devicetypes", "-j"], { encoding: "utf8" }));
    execFileSync("xcrun", ["simctl", "create", name, devicetypes.find((/** @type {any} */ d) => d.productFamily === "iPhone").identifier]);
    const theirs = simulator(name);
    try {
      assert.match((await proto("storage")).out, /Left alone, because nothing shows that this skill made it/);
      assert.equal((await proto("storage", "--clean")).code, 0);
      // After cleaning up, so that the tests below find what this one builds.
      const { code, out } = await proto("check", "watering", "--light");
      assert.equal(code, 2, out);
      assert.match(out, /nothing shows that the skill made it\. It was left alone:/);
      assert.deepEqual(simulator(name), theirs);
    } finally {
      // Made right here, so this test may delete it.
      execFileSync("xcrun", ["simctl", "delete", /** @type {string} */ (/\(([\dA-F-]{36})\)/.exec(theirs[0])?.[1])]);
    }
  });

  test("the package's components are found, with the reason when one cannot be used", async () => {
    const { code, out } = await proto("find", "project");
    assert.equal(code, 0, out);
    assert.match(out, /\[chosen\] +PlantRow/);
    assert.match(out, /Cannot be used on their own[\s\S]*not public: PlantPicture/);
    assert.match(out, /WeatherCard/);
  });

  test("a package can be named by hand from the start, and stays named", async () => {
    const system = path.join(project, ".prototypes/systems/project");
    const kept = path.join(project, ".prototypes/kept");
    fs.renameSync(system, kept);
    const first = await proto("find", "--platform", "swiftui", "--dir", "Packages/GardenKit");
    const named = () => JSON.parse(fs.readFileSync(path.join(system, "system.json"), "utf8"));
    assert.equal(first.code, 0, first.out);
    assert.equal(named().discovered, undefined);
    fs.rmSync(system, { recursive: true });
    assert.equal((await proto("find", "--platform", "swiftui")).code, 0);
    assert.equal(named().discovered, true);
    assert.equal((await proto("find", "project", "--dir", "Packages/GardenKit")).code, 0);
    assert.equal(named().discovered, undefined);
    fs.rmSync(system, { recursive: true });
    fs.renameSync(kept, system);
  });

  test("Apple's components come from this SDK, short unless asked", async () => {
    const { out } = await proto("components", "project", "Picker", "sheet", "PlantRow", "FancyTimeline");
    assert.match(out, /Picker {2}\(Apple\)/);
    assert.match(out, /more forms: add --all/);
    assert.match(out, /\.sheet {2}\(Apple\)/);
    assert.match(out, /FancyTimeline: NOT IN THIS SYSTEM/);
  });

  test("made-up names fail with file and line", async () => {
    const component = await changed("Pages/PlantPage.swift", "MoistureGauge(level: plant.moisture)", "MoistureRing(level: plant.moisture)", "check", "watering", "--static");
    assert.equal(component.code, 1, component.out);
    assert.match(component.out, /watering\/Pages\/PlantPage\.swift:16 {2}compiler: cannot find 'MoistureRing' in scope.*MoistureGauge/);
    const icon = await changed("Pages/PlantPage.swift", '"bell"', '"bell.sparkly"', "check", "watering", "--static");
    assert.equal(icon.code, 1, icon.out);
    assert.match(icon.out, /PlantPage\.swift:24 {2}unknown-icon: There is no SF Symbol "bell\.sparkly"/);
  });

  test("a walk names every mistake and goes on after it, and nothing is published", async () => {
    const notes = path.join(project, ".prototypes/notes");
    fs.cpSync(path.join(repo, "tests/e2e/phone/notes"), notes, { recursive: true });
    const { code, out } = await proto("check", "notes", "--light");
    if (shots && fs.existsSync(path.join(project, ".prototypes/.cache/notes"))) fs.cpSync(path.join(project, ".prototypes/.cache/notes"), path.join(shots, "notes"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 1, out);
    const errors = out.split(/^(?=ERROR )/m).slice(1);
    const expected = [
      /^ERROR notes\/Walk\.swift:8 {2}walk: \[light\] XCTAssertEqual failed: \("1"\) is not equal to \("2"\) - one note is new\n {4}Screenshot: (.+)\n/,
      // A field without a name used to be left out: "no controls at all".
      /^ERROR notes\/Walk\.swift:24 .*no text field named "Note"\. On the screen: "Title", a text field without a name, showing "Bread and milk"\. If it is[^\n]*\.accessibilityLabel\("Note"\)/,
      /^ERROR notes\/Walk\.swift:27 .*"Nothing stored" is on the screen, but it is not a real control/,
      /^ERROR notes\/Walk\.swift:28 .*dragging "Nothing stored" changed nothing/,
      /^ERROR notes\/Walk\.swift:31 .*iOS itself shows "[^\n]*Notifications" over the prototype/,
      /^ERROR notes\/Walk\.swift:33 {2}walk: \[light\] never saw "Never there"\n {4}Screenshot as the step began, before the walk scrolled: (.+)\n {4}Screenshot when it gave up, after scrolling: (.+)\n/,
    ];
    assert.equal(errors.length, expected.length, out);
    const pictures = expected.flatMap((reason, i) => {
      assert.match(errors[i], reason, out);
      return reason.exec(errors[i])?.slice(1) ?? [];
    });
    assert.equal(new Set(pictures.map((picture) => fs.readFileSync(picture, "base64"))).size, 3);
    assert.doesNotMatch(out, /trying again|not counted/);
    assert.equal(fs.existsSync(path.join(notes, "screens")), false);
  });

  test("the full check fails for an assertion in the last set only, on another thread", async () => {
    // Three whole walks took 13 minutes on GitHub's machines, and only the failure matters here.
    const check = `
    if walk.look == "large" {
        let done = DispatchSemaphore(value: 0)
        DispatchQueue.global().async { XCTFail("only in larger text"); done.signal() }
        done.wait()
    }
    if !walk.look.isEmpty { return }
`;
    const { code, out } = await changed("Walk.swift", 'try walk.page("plants")\n', `try walk.page("plants")${check}`, "check", "watering");
    assert.equal(code, 1, out);
    assert.match(out, /ERROR watering\/Walk\.swift:11 {2}walk: \[large\] failed - only in larger text\n/);
    assert.equal(out.match(/^ERROR/gm)?.length, 1, out);
    assert.equal(fs.existsSync(file("screens")), false);
  });

  test("Swift Testing is refused in a walk", async () => {
    const { code, out } = await changed("Walk.swift", 'try walk.page("plants")\n', 'try walk.page("plants")\n    #expect(1 == 2)\n', "check", "watering", "--static");
    assert.equal(code, 1, out);
    assert.match(out, /Walk\.swift:9 {2}walk: An iPhone walk is an XCTest[^\n]*Write XCTAssertTrue/);
  });

  test("the full check covers light, dark and larger text on a usual and a small iPhone, and leaves the project and other simulators alone", async () => {
    const info = JSON.parse(fs.readFileSync(file("prototype.json"), "utf8"));
    info.sizes = ["375x667"];
    info.pages[1].states[0].lightOnly = true;
    fs.writeFileSync(file("prototype.json"), JSON.stringify(info));
    const walk = fs.readFileSync(file("Walk.swift"), "utf8");
    const reminder = /^ {4}try walk\.restart\(\)\n {4}try walk\.tap\("Monstera"\)\n[\s\S]*?We will remind you tomorrow morning\."\)\n/m;
    assert.match(walk, reminder);
    fs.writeFileSync(file("Walk.swift"), walk.replace(reminder, '    if walk.look == "light" {\n$&    }\n'));
    const { code, out } = await proto("check", "watering");
    assert.equal(code, 0, out);
    assert.match(out, /"watering" is in the collection \(pending\)/);
    const { sets } = JSON.parse(fs.readFileSync(file("screens/walk.json"), "utf8"));
    assert.doesNotMatch(out, /takes it in the other looks too/);
    assert.deepEqual(Object.entries(sets).map(([set, { size }]) => `${set} ${size.join("x")}`), ["light 402x874", "dark 402x874", "large 402x874", "light-375x667 375x667", "dark-375x667 375x667", "large-375x667 375x667"]);
    for (const [set, { screens }] of Object.entries(sets)) {
      const light = set.startsWith("light");
      assert.equal(screens.some((/** @type {any} */ s) => s.image === "plant--remind"), light, set);
      for (const image of ["plants", "plants--empty", "plants--no-match", "plant", "plant--watered", "log", "log--error"]) assert.ok(screens.some((/** @type {any} */ s) => s.image === image), `${set} lacks ${image}`);
      for (const { image } of screens) assert.ok(fs.existsSync(file(`screens/${set}/${image}.png`)));
      // The walk comes by the list up to three times and by the plant up to twice: one screen each, with every way on.
      const ways = (/** @type {string} */ image) => screens.find((/** @type {any} */ s) => s.image === image).actions.map((/** @type {any} */ a) => a.label);
      assert.deepEqual(ways("plants"), ["Monstera", "Name or place"], set);
      assert.deepEqual(ways("plant"), ["Log watering", ...(light ? ["Remind me later"] : [])], set);
    }
    if (shots) fs.cpSync(file("screens"), path.join(shots, "watering"), { recursive: true });
    assert.deepEqual(project_(), untouched, "the project's own files changed");
    assert.equal(simulator(`${name} 375x667`).length, 1);
    const mine = simulator(name);
    assert.equal(mine.length, 1);
    assert.match(mine[0], /\(Shutdown\)/);
    // iOS adds about 160 MB of lock screen pictures at every start.
    const data = path.join(os.homedir(), "Library/Developer/CoreSimulator/Devices", /\(([\dA-F-]{36})\)/.exec(mine[0])?.[1] ?? "", "data/Library/Application Support");
    assert.ok(fs.existsSync(data));
    assert.equal(fs.existsSync(path.join(data, "PRBPosterExtensionDataStore")), false, "the simulator grows with every check");
    assert.deepEqual(simulator(bystander), other);
  });

  test("the app is not opened when it cannot be the version in the pictures, or while that prototype is checked", async () => {
    const kept = path.join(env.PROTO_SWIFTUI_HOME, "open-iphone");
    assert.equal(fs.readdirSync(kept).length, 1, "the full check keeps the app, a light one does not");
    fs.renameSync(kept, `${kept}-away`);
    try {
      const other = await changed("Data.swift", "import ", "// Changed after the check.\nimport ", "open", "watering");
      assert.equal(other.code, 2, other.out);
      assert.match(other.out, /changed after the pictures were taken/);
      // Whoever holds this lock is checking this prototype, which takes minutes.
      const build = fs.readdirSync(path.join(env.PROTO_SWIFTUI_HOME, "builds")).find((at) => at.startsWith("prototype-watering-"));
      const holder = spawn(process.execPath, ["--input-type=module", "-e", `import { tryLock } from ${JSON.stringify(path.join(tools, "tools.mjs"))}; await tryLock("build-${build}"); console.log("held"); setInterval(() => {}, 1000);`], { env, stdio: ["ignore", "pipe", "inherit"] });
      await once(/** @type {import("node:stream").Readable} */ (holder.stdout), "data");
      const busy = await proto("open", "watering");
      holder.kill();
      await once(holder, "exit");
      assert.equal(busy.code, 2, busy.out);
      assert.match(busy.out, /being checked right now/);
    } finally {
      fs.rmSync(kept, { recursive: true, force: true });
      fs.renameSync(`${kept}-away`, kept);
    }
  });

  test("the app opens in front in a simulator of its own, which goes away with its window and leaves others alone", { skip: !mayShow && "shows a window; only on CI or with PROTO_E2E_OPEN" }, async (t) => {
    const { attention, needsOwnSet, viewers } = await import(path.join(tools, "viewer.mjs"));
    const set = needsOwnSet() ? path.join(env.PROTO_SWIFTUI_HOME, "open-simulators") : "";
    /** Stands for one that somebody else's test is using. It has been started before, so that is quick. */
    const theirs = () => simulator(name)[0];
    const ours = () => spawnSync("xcrun", ["simctl", ...(set ? ["--set", set] : []), "list", "devices"], { encoding: "utf8" }).stdout.split("\n").map((line) => line.trim()).find((line) => line.startsWith(`${name} open (`)) ?? "";
    const udid = () => /\(([\dA-F-]{36})\)/.exec(ours())?.[1] ?? "none";
    const opened = () => execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8" }).split("\n").filter((line) => line.includes("/Prototype.app/Prototype ") && line.includes(udid()));
    try {
      let started = Date.now();
      const took = (/** @type {string} */ what) => (t.diagnostic(`${what}: ${((Date.now() - started) / 1000).toFixed(1)} s`), (started = Date.now()));
      // The app of the pictures, so it does not matter what the files say now.
      const first = await changed("Data.swift", "import ", "this does not even compile\nimport ", "open", "watering");
      took("first opening");
      assert.equal(first.code, 0, first.out);
      const [running, ...more] = opened();
      assert.deepEqual(more, []);
      assert.match(running, /-AppleLocale en_US/);
      assert.doesNotMatch(running, /prototype-walk/, "animations are on");
      const inFront = async () => {
        for (let i = 0; i < 60; i++) if (viewers(udid()).includes(attention([])?.front)) return true; else await sleep(500);
        return false;
      };
      assert.ok(await inFront(), `its window is not in front: ${JSON.stringify({ attention: attention(viewers(udid())), viewers: viewers(udid()) })}\n${first.out}\n${execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8" }).split("\n").filter((line) => /Simulator\.app|DeviceHub\.app/.test(line)).join("\n")}`);
      took("window in front");
      // Whoever shuts the simulator down goes by this count, so a window it does not see would end the app while it is used.
      for (let i = 0; i < 30 && !attention(viewers(udid()))?.windows; i++) await sleep(1000);
      const every = `ObjC.import("CoreGraphics"); JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID))).filter((w) => /Simulator|Device/.test(w.kCGWindowOwnerName)))`;
      assert.ok(attention(viewers(udid()))?.windows, `its window is not counted: ${JSON.stringify(viewers(udid()))} ${spawnSync("osascript", ["-l", "JavaScript", "-e", every], { encoding: "utf8" }).stdout}`);
      if (shots) {
        await sleep(5000);
        // Only to look at, so the test goes on without it.
        spawnSync("xcrun", ["simctl", ...(set ? ["--set", set] : []), "io", udid(), "screenshot", path.join(shots, "opened-app.png")]);
      }
      started = Date.now();
      const second = await proto("open", "watering");
      assert.equal(second.code, 0, second.out);
      took("second opening");
      assert.doesNotMatch(second.out, /Starting the simulator/, "it was still on");
      assert.deepEqual(opened(), [running], `the same app, as it was left: ${second.out}`);
      assert.ok(await inFront());

      // Only now: two that start at once are too much for GitHub's small Macs.
      execFileSync("xcrun", ["simctl", "boot", name]);
      assert.match(theirs(), /\(Booted\)/);
      // Until somebody has seen the window, its simulator stays on longer.
      await sleep(Math.max(0, started + 20_000 - Date.now()));
      // Quit like a user does. It is always a copy of ours.
      started = Date.now();
      for (const pid of viewers(udid())) execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}).terminate`]);
      for (let i = 0; i < 240 && !/\(Shutdown\)/.test(ours()); i++) await sleep(1000);
      took("shut down");
      assert.match(ours(), /\(Shutdown\)/);
      assert.match(theirs(), /\(Booted\)/, "somebody else's simulator was stopped");
    } finally {
      if (ours()) spawnSync("xcrun", ["simctl", ...(set ? ["--set", set] : []), "shutdown", `${name} open`]);
      spawnSync("xcrun", ["simctl", "shutdown", name]);
    }
  });

  test("a walk drags by a distance, onto something and in a list, and a new component comes with its samples", async () => {
    const shelf = path.join(project, ".prototypes/shelf");
    fs.cpSync(path.join(repo, "tests/e2e/phone/shelf"), shelf, { recursive: true });
    // What the compiler alone lets pass, with everything wrong at once.
    const bar = path.join(shelf, "Components/TimeBar/TimeBar.swift");
    const good = fs.readFileSync(bar, "utf8");
    fs.writeFileSync(bar, good.replace(".background(.orange.opacity(0.4))", ".background(Color(red: 1, green: 0.6, blue: 0)).font(.system(size: 13))").replace(/ +\.accessibilityAdjustableAction.*\n/, "").replace("    private func place", "    private let tools = Flow.tools\n    private func place"));
    const flow = fs.readFileSync(path.join(shelf, "Flow.swift"), "utf8");
    fs.writeFileSync(path.join(shelf, "Flow.swift"), flow.replace('.newComponent("TimeBar")', "").replace("struct Flow: View {", 'struct Flow: View {\n    static let tools = ["Plane"]'));
    const wrong = await proto("check", "shelf", "--static");
    fs.writeFileSync(bar, good);
    fs.writeFileSync(path.join(shelf, "Flow.swift"), flow);
    assert.equal(wrong.code, 1, wrong.out);
    for (const reason of [/TimeBar\.swift:\d+ {2}new-component: This colour is fixed/, /TimeBar\.swift:\d+ {2}new-component: This text has a fixed size/, /TimeBar\.swift:\d+ {2}new-component: VoiceOver cannot use a gesture/, /Flow\.swift:\d+ {2}new-component: Say where the new component shows: TimeBar\(\.\.\.\)\.newComponent\("TimeBar"\)/, /"TimeBar" does not build without the rest of the prototype: cannot find 'Flow' in scope/]) assert.match(wrong.out, reason);

    const { code, out } = await proto("check", "shelf");
    if (shots) fs.cpSync(path.join(project, ".prototypes/.cache/shelf"), path.join(shots, "shelf"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /handmade: (Nothing in Walk|A drag)/);
    for (const name of ["Brush", "Label"]) assert.match(out, new RegExp(`"${name}" did nothing the first time and worked the second`));
    const { sets } = JSON.parse(fs.readFileSync(path.join(project, ".prototypes/shelf/screens/walk.json"), "utf8"));
    const drags = sets.light.screens.flatMap((/** @type {any} */ s) => s.actions).filter((/** @type {any} */ a) => a.kind === "drag");
    assert.deepEqual(drags.map((/** @type {any} */ a) => [a.label, a.goal]), [["Varnish", undefined], ["Brush", undefined], ["Label", "Box"], ["Label", "Box"], ["Plane", "Mallet"]]);
    for (const { frame, end } of drags) assert.ok(frame.length === 4 && end.length === 2, JSON.stringify(drags));

    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(shelf, "screens/components.json"), "utf8")), { TimeBar: ["shelf", "shelf--later"] });
    const sheets = Object.entries(sets).map(([set, { screens }]) => ({ set, ...screens.find((/** @type {any} */ s) => s.image === "+TimeBar") }));
    assert.deepEqual(sheets.map(({ set, size }) => [set, size?.[0]]), [["light", 402], ["dark", 402], ["large", 402]]);
    // One picture from several screens, without a gap or a row twice: at half size, 1.5 pixels for a point.
    for (const { set, size } of sheets) {
      const png = fs.readFileSync(path.join(shelf, `screens/${set}/+TimeBar.png`));
      assert.ok(size[1] > 900, `${set}: ${size}`);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)].map((n, i) => Math.abs(n - size[i] * 1.5) <= 2), [true, true], `${set}: ${size}, ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
    }
    assert.ok(sheets[2].size[1] > sheets[0].size[1] * 1.2, "larger text makes the samples higher");
  });

  test("storage shows what is used and removes it", async () => {
    assert.match((await proto("storage")).out, /MB|GB/);
    assert.equal((await proto("storage", "--clean")).code, 0);
    assert.deepEqual([simulator(name), simulator(`${name} 375x667`), simulator(`${name} open`), simulator(bystander)], [[], [], [], other]);
    assert.ok(fs.existsSync(file("screens/walk.json")), "screenshots stay");
  });
});

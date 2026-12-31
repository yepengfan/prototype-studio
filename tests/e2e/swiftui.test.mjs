// The SwiftUI example with real Xcode and a real simulator, on a throwaway copy.
// It uses a simulator and build folder of its own, and removes them.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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

  test("a drawing that only looks like a button fails the walk, and nothing is published", async () => {
    const { code, out } = await changed("Pages/PlantPage.swift", 'Button("Remind me later", systemImage: "bell") { asking = true }', 'Text("Remind me later").onTapGesture { asking = true }', "check", "watering", "--light");
    assert.equal(code, 1, out);
    assert.match(out, /Walk\.swift:\d+ {2}walk: \[light\] "Remind me later" is on the screen, but it is not a real control/);
    assert.equal(fs.existsSync(file("screens")), false);
  });

  test("a failed assertion in Walk.swift fails the quick walk, once and with its line", async () => {
    const { code, out } = await changed("Walk.swift", 'try walk.page("plants")\n', 'try walk.page("plants")\n    XCTExpectFailure("known") { XCTFail("not counted") }\n    XCTAssertEqual(1, 2, "one plant is thirsty")\n', "check", "watering", "--light");
    assert.equal(code, 1, out);
    assert.match(out, /ERROR watering\/Walk\.swift:10 {2}walk: \[light\] XCTAssertEqual failed: \("1"\) is not equal to \("2"\) - one plant is thirsty\n/);
    assert.equal(out.match(/^ERROR/gm)?.length, 1, out);
    assert.doesNotMatch(out, /trying again|not counted/);
    assert.equal(fs.existsSync(file("screens")), false);
  });

  test("the full check fails for an assertion in the last set only, on another thread", async () => {
    const check = `
    if walk.set == "large" {
        let done = DispatchSemaphore(value: 0)
        DispatchQueue.global().async { XCTFail("only in larger text"); done.signal() }
        done.wait()
    }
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

  test("the full check covers light, dark and larger text, and leaves the project and other simulators alone", async () => {
    const { code, out } = await proto("check", "watering");
    assert.equal(code, 0, out);
    assert.match(out, /"watering" is in the collection \(pending\)/);
    const { sets } = JSON.parse(fs.readFileSync(file("screens/walk.json"), "utf8"));
    assert.deepEqual(Object.keys(sets), ["light", "dark", "large"]);
    for (const [set, { screens }] of Object.entries(sets)) {
      for (const image of ["plants", "plants--empty", "plants--no-match", "plant", "plant--remind", "plant--watered", "log", "log--error"]) assert.ok(screens.some((/** @type {any} */ s) => s.image === image), `${set} lacks ${image}`);
      for (const { image } of screens) assert.ok(fs.existsSync(file(`screens/${set}/${image}.png`)));
      // The walk comes by the list three times and by the plant twice: one screen each, with every way on.
      const ways = (/** @type {string} */ image) => screens.find((/** @type {any} */ s) => s.image === image).actions.map((/** @type {any} */ a) => a.label);
      assert.deepEqual(ways("plants"), ["Monstera", "Name or place"], set);
      assert.deepEqual(ways("plant"), ["Log watering", set === "large" ? "up" : "Remind me later"], set);
    }
    if (shots) fs.cpSync(file("screens"), path.join(shots, "watering"), { recursive: true });
    assert.deepEqual(project_(), untouched, "the project's own files changed");
    const mine = simulator(name);
    assert.equal(mine.length, 1);
    assert.match(mine[0], /\(Shutdown\)/);
    // iOS adds about 160 MB of lock screen pictures at every start.
    const data = path.join(os.homedir(), "Library/Developer/CoreSimulator/Devices", /\(([\dA-F-]{36})\)/.exec(mine[0])?.[1] ?? "", "data/Library/Application Support");
    assert.ok(fs.existsSync(data));
    assert.equal(fs.existsSync(path.join(data, "PRBPosterExtensionDataStore")), false, "the simulator grows with every check");
    assert.deepEqual(simulator(bystander), other);
  });

  test("a walk drags by a distance, onto something and in a list, and says so when nothing moved", async () => {
    const shelf = path.join(project, ".prototypes/shelf");
    fs.cpSync(path.join(repo, "tests/e2e/phone/shelf"), shelf, { recursive: true });
    const { code, out } = await proto("check", "shelf", "--light");
    if (shots) fs.cpSync(path.join(project, ".prototypes/.cache/shelf"), path.join(shots, "shelf"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /handmade: (Nothing in Walk|A drag)/);
    assert.match(out, /"Label" did nothing the first time and worked the second/);
    const { sets } = JSON.parse(fs.readFileSync(path.join(project, ".prototypes/.cache/shelf/quick/walk.json"), "utf8"));
    const drags = sets.light.screens.flatMap((/** @type {any} */ s) => s.actions).filter((/** @type {any} */ a) => a.kind === "drag");
    assert.deepEqual(drags.map((/** @type {any} */ a) => [a.label, a.goal]), [["Varnish", undefined], ["Label", "Box"], ["Label", "Box"], ["Plane", "Mallet"]]);
    for (const { frame, end } of drags) assert.ok(frame.length === 4 && end.length === 2, JSON.stringify(drags));

    fs.copyFileSync(path.join(repo, "tests/e2e/phone/wrong-shelf.swift"), path.join(shelf, "Walk.swift"));
    const wrong = await proto("check", "shelf", "--light");
    assert.equal(wrong.code, 1, wrong.out);
    assert.match(wrong.out, /Walk\.swift:7 {2}walk: \[light\] dragging "Nothing stored" changed nothing/);
  });

  test("storage shows what is used and removes it", async () => {
    assert.match((await proto("storage")).out, /MB|GB/);
    assert.equal((await proto("storage", "--clean")).code, 0);
    assert.deepEqual([simulator(name), simulator(bystander)], [[], other]);
    assert.ok(fs.existsSync(file("screens/walk.json")), "screenshots stay");
  });
});

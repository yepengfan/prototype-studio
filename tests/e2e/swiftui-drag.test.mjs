// Dragging, and a new component with its samples, in a real iPhone simulator. Apart from
// swiftui.test.mjs because GitHub runs it in the Mac job: the iPhone job has no time left for it.
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { addReview } from "../../skills/design-prototype/scripts/lib/reviews.mjs";
import { revisionOf, workspaceAt } from "../../skills/design-prototype/scripts/lib/workspace.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const cli = path.join(repo, "skills/design-prototype/scripts/proto.mjs");
const xcode = process.platform === "darwin" && spawnSync("xcodebuild", ["-version"]).status === 0;
const shots = process.env.PROTO_E2E_SHOTS;

describe("SwiftUI: dragging and a new component", { skip: !xcode && "needs a Mac with Xcode", concurrency: 1 }, () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-drag-"));
  const project = path.join(root, "garden");
  const env = { ...process.env, PROTO_SWIFTUI_HOME: path.join(root, "home"), PROTO_SIMULATOR_NAME: `design-prototype (drag test ${process.pid})` };
  /** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
  const proto = (...args) => new Promise((resolve) => execFile(process.execPath, [cli, ...args, "--project", project], { env, maxBuffer: 1e8 }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));

  before(() => {
    for (const source of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/garden"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
      const target = path.join(project, path.relative("examples/garden", source));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(repo, source), target);
    }
  });
  after(async () => {
    await proto("storage", "--clean", "--shared");
    fs.rmSync(root, { recursive: true, force: true });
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

  test("after the approval it goes into the project's package, and counts only once that builds", async () => {
    const ws = workspaceAt(project);
    addReview(ws, "shelf", { verdict: "approved", revision: revisionOf(ws, "shelf"), comments: [] });
    const told = await proto("handover", "shelf");
    assert.equal(told.code, 0, told.out);
    for (const text of [/Used on: [^\n]+\(also: [^\n]+\)/, /screens\/large\/\+TimeBar\.png/, /are in: Packages\/GardenKit/]) assert.match(told.out, text);

    const target = path.join(project, "Packages/GardenKit/Sources/GardenKit/TimeBar.swift");
    const moved = fs.readFileSync(path.join(project, ".prototypes/shelf/Components/TimeBar/TimeBar.swift"), "utf8").replace("struct TimeBar: View {", "public struct TimeBar: View {").replace("    var body:", "    public init(title: String, hours: Range<Int>, start: Int, onMove: @escaping (Int) -> Void) { (self.title, self.hours, self.start, self.onMove) = (title, hours, start, onMove) }\n\n    public var body:");
    fs.writeFileSync(target, moved.replace("import SwiftUI\n", "import SwiftUI\nimport NoSuchKit\n"));
    const broken = await proto("handover", "shelf", "--added", "TimeBar");
    assert.equal(broken.code, 2, broken.out);
    assert.match(broken.out, /NoSuchKit[\s\S]*"TimeBar" was not recorded/);
    assert.equal(fs.existsSync(path.join(project, ".prototypes/components.json")), false);

    fs.writeFileSync(target, moved);
    const { code, out } = await proto("handover", "shelf", "--added", "TimeBar");
    assert.equal(code, 0, out);
    assert.match(out, /in Packages\/GardenKit\/Sources\/GardenKit\/TimeBar\.swift/);
    assert.match(out, /Prototypes may use it from now on/);
    assert.match(out, /Changed, for the same pull request: \.prototypes\/components\.json, \.prototypes\/systems\/project\/choice\.json/);
    assert.doesNotMatch(out, /parameters changed/);
  });
});

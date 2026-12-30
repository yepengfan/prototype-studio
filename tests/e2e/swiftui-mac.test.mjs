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
  const env = { ...process.env, PROTO_SWIFTUI_HOME: home };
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

  before(() => {
    for (const source of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/calendar"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
      const target = path.join(project, path.relative("examples/calendar", source));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(repo, source), target);
    }
    fs.cpSync(path.join(fixtures, "bench"), path.join(work, "bench"), { recursive: true });
    execFileSync("swiftc", ["-O", path.join(fixtures, "desktop.swift"), "-o", path.join(root, "desktop")]);
  });
  after(async () => {
    await proto("storage", "--clean");
    const left = copies();
    fs.rmSync(root, { recursive: true, force: true });
    assert.deepEqual(left, [], "a prototype is still running");
  });

  test("the full check covers small and large windows in light and dark, and nobody notices it", async () => {
    const report = path.join(root, "desktop.json");
    const watch = spawn(path.join(root, "desktop"), ["Prototype", report], { stdio: ["pipe", "inherit", "inherit"] });
    const { code, out } = await proto("check", "calendar");
    watch.stdin.end();
    await once(watch, "exit");
    if (shots && fs.existsSync(path.join(work, "calendar/screens"))) fs.cpSync(path.join(work, "calendar/screens"), path.join(shots, "calendar"), { recursive: true });
    if (shots && code) fs.cpSync(path.join(work, ".cache/calendar/walk"), path.join(shots, "failed"), { recursive: true });
    assert.equal(code, 0, out);
    assert.match(out, /"calendar" is in the collection \(pending\)/);

    const desktop = JSON.parse(fs.readFileSync(report, "utf8"));
    console.log("desktop during the walk:", JSON.stringify(desktop));
    assert.ok(desktop.belowWallpaper > 100, "the watcher saw no window of the prototype at all");
    assert.equal(desktop.prototypeInFront, 0, "the prototype came to the front");
    assert.equal(desktop.aboveWallpaper, 0, "a window of the prototype could be seen");
    // On a Mac somebody works on, the pointer moves anyway.
    if (process.env.CI) assert.equal(desktop.pointerMoved, 0, "the pointer moved");

    const { sets } = JSON.parse(read("calendar/screens/walk.json"));
    assert.deepEqual(Object.keys(sets), SETS);
    for (const [set, { size, screens }] of Object.entries(sets)) {
      assert.deepEqual(size, set.endsWith("small") ? [1012, 712] : [1552, 1012], set);
      for (const image of ["month", "month--event", "month--menu", "month--jump", "month--added", "month--search", "month--empty", "week", "editor", "editor--error", "totals", "settings", "settings--alerts"]) assert.ok(screens.some((/** @type {any} */ s) => s.image === image), `${set} lacks ${image}`);
      for (const { image } of screens) assert.ok(fs.statSync(path.join(work, `calendar/screens/${set}/${image}.avif`)).size > 5000, `${set}/${image}`);
      const actions = screens.flatMap((/** @type {any} */ s) => s.actions);
      for (const kind of ["tap", "type", "shortcut", "rightClick", ...(set.endsWith("small") ? ["scroll"] : [])]) assert.ok(actions.some((/** @type {any} */ a) => a.kind === kind), `${set} has no ${kind}`);
    }
  });

  test("every kind of control works: alerts, submenus, rows, long tables, steppers, text, scrolling", async () => {
    const { code, out } = await proto("check", "bench", "--light");
    if (shots) fs.cpSync(path.join(work, ".cache/bench"), path.join(shots, "bench"), { recursive: true, filter: (at) => !at.includes("/xcode") });
    assert.equal(code, 0, out);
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
      '"Level" is a slider, and a walk cannot drag',
      '"Only a text" is on the screen, but it is not a real control',
      '"Arrange" opens a menu. Use walk.menu("Arrange")',
      '"Empty the shelf" opened no menu',
      "nothing reacts to the shortcut ⌘J",
      "this area cannot scroll further down",
      '"Board" fits several controls',
    ]) assert.ok(out.includes(reason), `${reason}\n\n${out}`);
  });

  test("an action a Mac walk does not have is explained by the compiler", async () => {
    const { code, out } = await replaced({ "bench/Walk.swift": read("bench/Walk.swift").replace('try walk.click("Stock")', 'try walk.drag("Stock", to: "Notes")') }, "check", "bench", "--static");
    assert.equal(code, 1, out);
    assert.match(out, /Walk\.swift:\d+ {2}compiler: 'drag\(_:to:\)' is unavailable: A Mac walk cannot drag\. The user can, with Open the app/);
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

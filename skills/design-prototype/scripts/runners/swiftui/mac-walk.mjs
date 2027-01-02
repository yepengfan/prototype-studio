// Runs a Mac prototype's walk on this Mac: a small and a large window, and the sizes the
// prototype adds, each in light and dark mode. The app walks and captures itself, below the wallpaper, so the user
// can keep working. Every restart in the walk is a start of its own, several at once.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserError, toPosix } from "../../lib/workspace.mjs";
import { failurePictures, publish } from "./walk.mjs";
import { MAC_SIZES } from "./platforms.mjs";
import { HOME, must, run, withCleanup, withLock } from "./tools.mjs";

/**
 * @typedef {import("./walk.mjs").Recording} Recording
 * @typedef {import("../index.mjs").Finding} Finding
 * @typedef {{ message: string, file?: string, line?: number, crashed?: boolean, before?: string }} Problem
 * @typedef {{ size: [number, number], actual?: [number, number], brightness: number, screens: import("./walk.mjs").Step[], restless: string[], error?: Problem, missing?: string[] }} Part
 */

/** A further size is its own name. */
const pointsOf = (/** @type {string} */ set) => MAC_SIZES[set.split("-")[1]] ?? set.split("-")[1];
export const setsOf = (/** @type {import("../index.mjs").Prototype} */ info) => [...Object.keys(MAC_SIZES), ...(info.sizes ?? [])].flatMap((size) => [`light-${size}`, `dark-${size}`]);
export const quickSets = ["light-small"];

/** Copies of the app at once. Each has its own identifier, so their saved settings stay apart. */
const COPIES = Math.max(2, Math.min(6, Math.floor(os.availableParallelism() / 2)));
const APPS = path.join(HOME, "walk");
/** The app writes here and not into the project, which may be in Documents: macOS would ask the user for access. */
const OUT = path.join(APPS, "out");
/** Tests and other homes on this Mac must not share settings with these copies. */
const PREFIX = `local.design-prototype.walk.${createHash("sha256").update(HOME).digest("hex").slice(0, 8)}`;
/** Held while any Mac prototype is walked. "Open the app" looks at it too. */
export const WALK_LOCK = "mac-walk";

/** @type {import("./walk.mjs").Recorder} */
export const record = ({ build, info, folder, dir }, wanted) =>
  withLock(WALK_LOCK, "Another Mac prototype is being walked. Waiting for it to finish ...", () =>
    withCleanup(removeCopies, async () => {
      fs.rmSync(folder, { recursive: true, force: true });
      removeCopies();
      for (const set of wanted) fs.mkdirSync(path.join(OUT, set), { recursive: true });
      const app = path.join(build.products, "Prototype.app");
      const copies = Array.from({ length: COPIES }, (_, i) => makeCopy(app, path.join(APPS, String(i)), `${PREFIX}.${i}`));
      try {
        return await recordAll(app, copies, OUT, dir, wanted, info, folder);
      } finally {
        fs.cpSync(OUT, folder, { recursive: true });
        removeCopies();
      }
    }),
  );

/** @param {string} app @param {string} to @param {string} id @returns {{ app: string, id: string }} */
function makeCopy(app, to, id) {
  fs.mkdirSync(to, { recursive: true });
  const own = path.join(to, "Prototype.app");
  cloneApp(app, own);
  setInfo(own, { CFBundleIdentifier: id });
  return { app: own, id };
}

/** On Apple's file system a clone takes no space. */
export function cloneApp(/** @type {string} */ from, /** @type {string} */ to) {
  fs.rmSync(to, { recursive: true, force: true });
  const { status, stderr } = spawnSync("cp", ["-cR", from, to], { encoding: "utf8" });
  if (status !== 0) fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  if (!fs.existsSync(to)) throw new UserError(`The app could not be copied to ${to}: ${stderr}`);
}

/** Change values in an app's Info.plist; null removes one. */
export function setInfo(/** @type {string} */ app, /** @type {Record<string, string | null>} */ values) {
  // An app for the iPhone has no Contents folder.
  const file = [path.join(app, "Contents/Info.plist"), path.join(app, "Info.plist")].find((at) => fs.existsSync(at)) ?? "";
  for (const [key, value] of Object.entries(values)) spawnSync("plutil", value === null ? ["-remove", key, file] : ["-replace", key, "-string", value, file]);
}

/** Process ids of the app in this folder, and only of that one. */
export function running(/** @type {string} */ app) {
  const start = path.join(app, "Contents/MacOS/Prototype");
  const { stdout } = spawnSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 });
  return (stdout ?? "").split("\n").flatMap((line) => {
    const [, pid, command] = /^\s*(\d+) (.*)$/.exec(line) ?? [];
    return command === start || command?.startsWith(`${start} `) ? [Number(pid)] : [];
  });
}

export function stop(/** @type {string} */ app) {
  for (const pid of running(app))
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It ended by itself in the meantime.
    }
}

/** What macOS remembers about an app: window positions, the last Settings tab. */
export function forget(/** @type {string} */ id) {
  spawnSync("defaults", ["delete", id], { stdio: "ignore" });
  fs.rmSync(path.join(os.homedir(), "Library/Preferences", `${id}.plist`), { force: true });
  fs.rmSync(path.join(os.homedir(), "Library/Saved Application State", `${id}.savedState`), { recursive: true, force: true });
}

function removeCopies() {
  for (const slot of fs.existsSync(APPS) ? fs.readdirSync(APPS) : []) {
    stop(path.join(APPS, slot, "Prototype.app"));
    forget(`${PREFIX}.${slot}`);
  }
  fs.rmSync(APPS, { recursive: true, force: true, maxRetries: 3 });
}

/** How system texts and dates read, for every way the app is started. */
export const language = (/** @type {string} */ locale) => ["-AppleLocale", locale, "-AppleLanguages", `(${locale.replace(/_[A-Z]+$/, "")})`, "-ApplePersistenceIgnoreState", "YES"];

/**
 * @param {string} app @param {{ app: string, id: string }[]} copies
 * @param {string} folder @param {string} dir @param {string[]} wanted @param {import("../index.mjs").Prototype} info
 * @param {string} kept  Where the pictures are once this is over.
 * @returns {Promise<import("./walk.mjs").Recorded>}
 */
async function recordAll(app, copies, folder, dir, wanted, info, kept) {
  const locale = info.locale ?? "en_US";
  const program = path.join(app, "Contents/MacOS/Prototype");
  // Without a window, so it needs none of the care below.
  const planFile = path.join(folder, "plan.json");
  const planned = await run(program, ["-walk-plan", planFile, "-walk-sets", wanted.join(",")], { timeout: 60_000 });
  /** @type {Record<string, string[]> & { error?: string }} */
  const plan = fs.existsSync(planFile) ? JSON.parse(fs.readFileSync(planFile, "utf8")) : {};
  const last = lastWords(planned.out);
  if (planned.code !== 0 && !last) throw new UserError(`Walk.swift could not be read for its restarts:\n${planned.out.trim().slice(-2000)}`);
  if (planned.code !== 0 || plan.error) return { recordings: new Map(), errors: [{ ...at(last?.line), rule: "walk", message: `Walk.swift stopped with: ${last?.text ?? plan.error}. ${OWN_CHECK}` }], warnings: [], absent: [] };

  // The samples of a new component are one more part each, so the parts still run side by side.
  /** @type {{ state: string, samples?: string }[]} */
  const sheets = (info.components ?? []).map((c) => ({ state: "", samples: c.name }));
  const jobs = wanted.flatMap((set) => [...plan[set].map((state) => ({ state })), ...sheets].map((what, part) => ({ set, part, ...what })));
  /** @type {Map<string, Part[]>} */
  const parts = new Map(wanted.map((set) => [set, []]));
  let refused = 0;
  /** @type {string[] | undefined} */
  let missing;
  // The first one alone: if this macOS lacks something, one start is enough to know.
  const next = async (/** @type {{ app: string, id: string }} */ copy) => {
    const job = missing ? undefined : jobs.shift();
    if (!job) return false;
    const { part, retried } = await start(copy, path.join(folder, job.set), job, locale);
    if (retried) refused++;
    missing ??= part.missing;
    /** @type {Part[]} */ (parts.get(job.set))[job.part] = part;
    return true;
  };
  await next(copies[0]);
  await Promise.all(copies.map(async (copy) => { while (await next(copy)); }));
  if (missing) throw new UserError(`This macOS (${spawnSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).stdout.trim()}) lacks something that Mac prototypes need to be walked without disturbing you:\n${missing.map((m) => `  ${m}`).join("\n")}\nNothing was opened and no picture was taken. Update the design-prototype skill, or tell the user that Mac prototypes do not work on this macOS yet. Do not work around it.`);

  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];
  // The same mistake usually shows in every set; say it once.
  /** @type {Map<string, { problem: Problem, sets: string[], shots: (string | undefined)[] }>} */
  const problems = new Map();
  for (const [set, list] of parts)
    list.forEach(({ error }, part) => {
      if (!error) return;
      const key = `${error.file}:${error.line} ${error.message}`;
      const known = problems.get(key) ?? { problem: error, sets: [], shots: [`_failed-${part}.png`, error.before].map((shot) => (shot && fs.existsSync(path.join(folder, set, shot)) ? path.join(kept, set, shot) : undefined)) };
      known.sets.push(set);
      problems.set(key, known);
    });
  for (const { problem, sets, shots } of problems.values())
    errors.push({ ...(problem.file ? { file: toPosix(path.relative(dir, problem.file)), line: problem.line } : {}), rule: "walk", message: `[${[...new Set(sets)].join(", ")}] ${problem.message}${failurePictures(shots[0], shots[1])}` });

  if (refused) warnings.push({ rule: "walk", message: `macOS refused to start the app ${refused === 1 ? "once" : `${refused} times`}, before it ran, and started it the second time. This says nothing about the prototype.` });
  for (const page of new Set([...parts.values()].flat().flatMap((p) => p.restless))) warnings.push({ rule: "walk", message: `${page.startsWith("+") ? `The new component "${page.slice(1)}"` : `Page "${page}"`} never came to rest: something in it keeps moving, so its pictures differ from check to check.` });
  for (const [set, [first]] of parts) if (first?.actual) warnings.push({ rule: "window", message: `[${set}] The window should be ${pointsOf(set).replace("x", " by ")} points and is ${first.actual.join(" by ")}: the page sets a smallest, largest or fixed size.` });

  const absent = missingAssets(folder, wanted);
  if (errors.length) return { recordings: new Map(), errors, warnings, absent };

  await must(program, ["-walk-finish", folder], { timeout: 300_000 });
  /** @type {Map<string, Recording>} */
  const recordings = new Map();
  for (const [set, list] of parts) {
    /** @type {{ same: Record<string, string>, type: string, reach: number[] }} */
    const { same, type, reach } = JSON.parse(fs.readFileSync(path.join(folder, set, "pictures.json"), "utf8"));
    const screens = list.flatMap((p) => p.screens).map((s) => ({ ...s, shot: same[s.shot].replace(/png$/, type), ...(s.action ? { action: moved(s.action, reach) } : {}) }));
    const [width, height] = list[0].size;
    recordings.set(set, { size: [width + reach[0] + reach[2], height + reach[1] + reach[3]], brightness: list[0].brightness, screens });
  }
  return { recordings, errors, warnings, absent };
}

/**
 * A popover that reaches further out makes every picture of its set larger, to the left, up,
 * to the right and down, and so moves what is in it. Exported for the tests.
 * @param {import("./walk.mjs").Action} action @param {number[]} reach @returns {import("./walk.mjs").Action}
 */
export function moved(action, [left, up]) {
  const { frame, end } = action;
  return { ...action, ...(frame ? { frame: [frame[0] + left, frame[1] + up, frame[2], frame[3]] } : {}), ...(end ? { end: [end[0] + left, end[1] + up] } : {}) };
}

const OWN_CHECK = 'Walk.swift also runs once without the app, to find its restarts, so a check of your own cannot look at the app. Write try walk.see("text") or try walk.gone("text").';

/** What Swift or AppKit said when the app stopped by itself, and the line if that was in Walk.swift. */
function lastWords(/** @type {string} */ out) {
  const [, file, line, text] = /(?:([^\s/]+\.swift):(\d+): )?((?:Fatal error|Assertion failed|Precondition failed|Terminating app).*)/.exec(out) ?? [];
  return text ? { text: text.slice(0, 500), line: file === "Walk.swift" ? Number(line) : undefined } : undefined;
}

const at = (/** @type {number | undefined} */ line) => (line ? { file: "Walk.swift", line } : {});

/** One start of the app, for one part of the walk. */
async function start(/** @type {{ app: string, id: string }} */ copy, /** @type {string} */ folder, /** @type {{ set: string, part: number, state: string, samples?: string }} */ { set, part, state, samples }, /** @type {string} */ locale) {
  const [look] = set.split("-");
  forget(copy.id);
  const log = path.join(folder, `log-${part}.txt`);
  // The alert style: macOS 27 draws an alert's text in one window and its glass in another, and a picture has only the glass.
  // "open" makes the app answer for its own permissions instead of borrowing the terminal's. -g keeps it in the background.
  const open = () =>
    run("open", [
      "-g", "-n", "-W", "--stderr", log, "--env", "OS_ACTIVITY_DT_MODE=YES", copy.app, "--args", "-walk-folder", folder, "-walk-set", set, "-walk-part", String(part), "-walk-size", pointsOf(set), "-walk-dark", look === "dark" ? "1" : "0", "-prototype-state", state, ...(samples ? ["-prototype-samples", samples] : []), ...language(locale),
      "-AppleReduceDesktopTinting", "YES", "-AppleShowScrollBars", "WhenScrolling", "-NSAutomaticWindowAnimationsEnabled", "NO", "-NSAlertUseGlassWindowStyle", "NO", "-NSTextInsertionPointBlinkPeriodOff", "0", "-NSTextInsertionPointBlinkPeriodOn", "100000",
    ], { timeout: 240_000 });
  let { code, out } = await open();
  let retried = false;
  // macOS sometimes refuses to start a copy right after another one ended (error -600). Then the app never ran, so
  // trying again hides nothing about the prototype. Anything that goes wrong after the start is not repeated.
  if (code && /_LSOpenURLs/.test(out)) {
    retried = true;
    stop(copy.app);
    await new Promise((resolve) => setTimeout(resolve, 500));
    ({ code, out } = await open());
  }
  stop(copy.app);
  const file = path.join(folder, `part-${part}.json`);
  if (fs.existsSync(file)) return { part: /** @type {Part} */ (JSON.parse(fs.readFileSync(file, "utf8"))), retried };

  const place = path.join(folder, `place-${part}.json`);
  const at = fs.existsSync(place) ? JSON.parse(fs.readFileSync(place, "utf8")) : {};
  const said = fs.existsSync(log) ? lastWords(fs.readFileSync(log, "utf8"))?.text : "";
  const message = code ? `macOS could not start the app: ${out.trim().slice(-300)}` : `The app stopped ${samples ? `while it showed the samples of the new component "${samples}"` : "during this step"}.${said ? `\n    ${said}` : " It crashed or quit."}`;
  return { part: /** @type {Part} */ ({ size: [0, 0], brightness: 0, screens: [], restless: [], error: { message, ...at } }), retried };
}

/** Icons, colours and images the app asked for in vain, from what it logged. */
function missingAssets(/** @type {string} */ folder, /** @type {string[]} */ wanted) {
  /** @type {Map<string, { kind: string, name: string }>} */
  const absent = new Map();
  for (const set of wanted)
    for (const file of fs.readdirSync(path.join(folder, set)).filter((f) => f.startsWith("log-")))
      for (const [text, kind, name] of fs.readFileSync(path.join(folder, set, file), "utf8").matchAll(/No (symbol|color|image) named '([^']+)' found/g)) absent.set(text, { kind, name });
  return [...absent.values()];
}

/** The same screens as PNG, for an agent to look at: not every tool reads the small files. */
export function readable(/** @type {Map<string, Recording>} */ recordings, /** @type {string} */ folder, /** @type {string} */ to) {
  fs.rmSync(to, { recursive: true, force: true });
  for (const [set, recording] of recordings) publish({ ...recording, screens: recording.screens.map((s) => ({ ...s, shot: s.shot.replace(/\.\w+$/, ".png") })) }, path.join(folder, set), path.join(to, set));
  fs.rmSync(folder, { recursive: true, force: true });
  return to;
}

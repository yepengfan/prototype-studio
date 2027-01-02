// "Open the app": starts a prototype for real, so a reviewer can drag, scroll, type and hover.
// Only when a person asks for it. It opens the build the pictures were taken of, kept after
// each full check, or builds the same sources again. A Mac prototype becomes a normal app;
// an iPhone prototype opens in a simulator of its own, see open-iphone.mjs.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { UserError, prototypeDir, writeJson } from "../../lib/workspace.mjs";
import { buildProblem, withBuild } from "./build.mjs";
import { contentOf } from "./checker.mjs";
import { WALK_LOCK, cloneApp, forget, language, running, setInfo, stop } from "./mac-walk.mjs";
import { launch } from "./open-iphone.mjs";
import { isMac } from "./platforms.mjs";
import { HOME, megabytes, run, tryLock, unavailable } from "./tools.mjs";
import { fingerprint } from "./walk.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 */

/** Each kind has its own share, so that one cannot push out the other. */
const MAC_APPS = path.join(HOME, "open");
const IPHONE_APPS = path.join(HOME, "open-iphone");
const appsOf = (/** @type {string} */ platform) => (isMac(platform) ? MAC_APPS : IPHONE_APPS);
/** Prototypes of a kind whose app is kept. Each takes about a megabyte. */
const KEEP = 10;

/** An expected failure. The review page has its own words for each code. */
export class OpenError extends UserError {
  constructor(/** @type {string} */ code, /** @type {string} */ message) {
    super(message);
    this.code = code;
  }
}

const hashOf = (/** @type {Workspace} */ ws, /** @type {string} */ id) => createHash("sha256").update(HOME).update(ws.dir).update(id).digest("hex").slice(0, 10);
/** Whether a folder of a kept app, "<id>-<hash>", belongs to this project. */
const isOwn = (/** @type {Workspace} */ ws, /** @type {string} */ name) => name.slice(-10) === hashOf(ws, name.slice(0, -11));

/** The kept build, the copy that runs, and the identifier that keeps its settings apart from everything else. */
function placeOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ { id, platform }) {
  const hash = hashOf(ws, id);
  const dir = path.join(appsOf(platform), `${id}-${hash}`);
  return { dir, kept: path.join(dir, "kept/Prototype.app"), open: path.join(dir, "open/Prototype.app"), bundle: `local.design-prototype.open.${hash}` };
}

const stampOf = (/** @type {string} */ app) => {
  const file = path.join(path.dirname(app), "source.json");
  return fs.existsSync(app) && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).source : null;
};

function put(/** @type {string} */ from, /** @type {string} */ to, /** @type {string} */ source) {
  fs.rmSync(path.dirname(to), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  cloneApp(from, to);
  // Last: its presence marks a complete copy.
  writeJson(path.join(path.dirname(to), "source.json"), { source });
}

/** After a full check: the app of exactly these pictures. */
export function keepForOpening(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {import("./build.mjs").Build} */ build, /** @type {string} */ source) {
  const { dir, kept } = placeOf(ws, info);
  const apps = path.dirname(dir);
  put(path.join(build.products, "Prototype.app"), kept, source);
  const age = (/** @type {string} */ other) => fs.statSync(other).mtimeMs;
  const others = fs.readdirSync(apps).map((name) => path.join(apps, name)).filter((other) => other !== dir && !running(path.join(other, "open/Prototype.app")).length);
  for (const other of others.sort((a, b) => age(b) - age(a)).slice(KEEP - 1)) fs.rmSync(other, { recursive: true, force: true });
}

/** What the pictures on the page were taken of. */
function sourceOf(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const recording = path.join(prototypeDir(ws, info.id), "screens/walk.json");
  const source = fs.existsSync(recording) ? JSON.parse(fs.readFileSync(recording, "utf8")).source : null;
  if (!source) throw new OpenError("unchecked", `There is no app of the pictures of "${info.id}" yet. Run: check ${info.id}`);
  return source;
}

/** @returns {Promise<{ built: boolean }>}  `built`: the kept app was gone, so the same sources were built again. */
export async function openMac(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  if (process.platform !== "darwin") throw new OpenError("not-mac", "This is a Mac app, and this is not a Mac. Open it on a Mac with Xcode; the pictures can be reviewed anywhere.");
  const source = sourceOf(ws, info);

  const place = placeOf(ws, info);
  // Never during a walk or a check, and never two at once.
  const walks = await tryLock(WALK_LOCK);
  if (!walks) throw new OpenError("busy", "A Mac prototype is being checked right now. Try again when that is done.");
  const own = await tryLock(`open-${path.basename(place.dir)}`);
  if (!own) {
    walks();
    throw new OpenError("busy", `"${info.id}" is already being opened.`);
  }
  try {
    const built = stampOf(place.kept) !== source;
    if (built) await buildAgain(ws, info, source, place.kept);

    // Still open from before: bring that one to the front. An older version makes room.
    if (stampOf(place.open) !== source || !running(place.open).length) {
      stop(place.open);
      put(place.kept, place.open, source);
      forget(place.bundle);
      setInfo(place.open, { CFBundleIdentifier: place.bundle, CFBundleName: info.name, CFBundleDisplayName: info.name, LSUIElement: null });
    }
    const start = () => run("open", [place.open, "--args", ...(info.window ? ["-prototype-window", info.window] : []), ...language(info.locale ?? "en_US")], { timeout: 60_000 });
    let { code, out } = await start();
    if (code && /_LSOpenURLs/.test(out)) {
      stop(place.open);
      await new Promise((resolve) => setTimeout(resolve, 500));
      ({ code, out } = await start());
    }
    for (let i = 0; i < 20 && !running(place.open).length; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    if (code || !running(place.open).length) throw new OpenError("failed", `macOS did not start the app: ${out.trim().slice(-300) || "it ended at once"}`);
    return { built };
  } finally {
    own();
    walks();
  }
}

/**
 * On the usual iPhone, whatever further sizes the pictures have. A check may run meanwhile: it has another simulator.
 * @returns {Promise<{ built: boolean }>}
 */
export async function openIphone(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {(step: import("../index.mjs").OpenStep) => void} */ say = () => {}) {
  if (process.platform !== "darwin") throw new OpenError("not-mac", "An iPhone prototype opens in Apple's simulator, and this is not a Mac. Open it on a Mac with Xcode; the pictures can be reviewed anywhere.");
  const source = sourceOf(ws, info);
  const why = unavailable(info.platform);
  if (why) throw new OpenError("no-simulator", why);

  const { kept, open } = placeOf(ws, info);
  const built = stampOf(kept) !== source;
  if (built) {
    say("build");
    await buildAgain(ws, info, source, kept);
  }
  const locale = info.locale ?? "en_US";
  const problem = await launch({ kept, copy: open, stamp: [path.basename(path.dirname(path.dirname(kept))), source, locale].join(" "), name: info.name, arguments: language(locale) }, say);
  if (problem) throw new OpenError(problem.code, problem.message);
  return { built };
}

/** Only if it gives the version in the pictures. */
async function buildAgain(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {string} */ source, /** @type {string} */ kept) {
  const why = unavailable(info.platform);
  if (why) throw new OpenError(/macOS/.test(why) ? "old-macos" : "no-xcode", why);
  // A check of the same prototype holds its build for minutes. On the Mac that is known by now: open looks at the walk first.
  const busy = isMac(info.platform) ? undefined : () => new OpenError("checking", `"${info.id}" is being checked right now. Try again when that is done.`);
  const content = await contentOf(ws, info);
  if (fingerprint(content) !== source) throw new OpenError("changed", `The files of "${info.id}", or the project's components in it, changed after the pictures were taken, and the app in the pictures is not on this Mac any more. Run: check ${info.id}`);
  await withBuild(ws, "prototype", info.id, content, async (build) => {
    if (build.code !== 0) throw new OpenError("failed", `The app does not build on this Mac:\n${buildProblem(build.out)}`);
    put(path.join(build.products, "Prototype.app"), kept, source);
  }, busy);
}

const all = (/** @type {string} */ apps) => (fs.existsSync(apps) ? fs.readdirSync(apps) : []);
/** Kept apps of this project, and of all others. */
export function openUse(/** @type {Workspace} */ ws, /** @type {string} */ platform) {
  const apps = all(appsOf(platform));
  const use = (/** @type {string[]} */ names) => ({ count: names.length, size: names.reduce((sum, name) => sum + megabytes(path.join(appsOf(platform), name)), 0) });
  return { own: use(apps.filter((name) => isOwn(ws, name))), others: use(apps.filter((name) => !isOwn(ws, name))) };
}

/** @returns {string[]} what stayed, because it is open. `others`: also the apps of other projects. */
export function removeOpen(/** @type {Workspace} */ ws, /** @type {string} */ platform, others = false) {
  const apps = appsOf(platform);
  const names = all(apps).filter((name) => others || isOwn(ws, name));
  // An iPhone prototype that is open runs from a copy inside the simulator.
  const busy = isMac(platform) ? names.filter((name) => running(path.join(apps, name, "open/Prototype.app")).length) : [];
  for (const name of names) {
    if (busy.includes(name)) continue;
    if (isMac(platform)) forget(`local.design-prototype.open.${name.slice(-10)}`);
    fs.rmSync(path.join(apps, name), { recursive: true, force: true });
  }
  return busy;
}

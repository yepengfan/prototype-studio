// The app that shows a simulator's window. It is Apple's, and it knows the simulators of everybody
// on this Mac. Quitting it shuts all of them down, also those of a test that is running and has no
// window. So the skill starts a copy of its own, in a way that quitting that copy stops nothing:
//
// Xcode 27 has DeviceHub.app. Its setting "Stop simulators on quit" can be switched off for one
// copy when that is started. The user's own setting, and a Device Hub they have open, stay as they are.
//
// Xcode 26 has Simulator.app. It also opens a window for every simulator that anybody starts. So
// there the skill keeps its simulator in a folder of its own, and its copy knows only that folder.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { run, spawnText } from "./tools.mjs";

/** @type {{ app: string, hub: boolean } | undefined} */
let found;
function viewer() {
  if (found) return found;
  const developer = spawnText("xcode-select", ["-p"]);
  const hub = path.join(developer, "../Applications/DeviceHub.app");
  return (found = fs.existsSync(hub) ? { app: hub, hub: true } : { app: path.join(developer, "Applications/Simulator.app"), hub: false });
}

export const needsOwnSet = () => !viewer().hub;

/** Names the simulator for Simulator.app, and our copy of either app for us. */
const MINE = "-CurrentDeviceUDID";

/** Process ids of our copy, never of one that somebody else has open. */
export function viewers(/** @type {string} */ udid) {
  const { stdout } = spawnSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 });
  return viewersIn(stdout ?? "", udid);
}
/** Exported for the tests. @returns {number[]} */
export const viewersIn = (/** @type {string} */ list, /** @type {string} */ udid) =>
  list.split("\n").flatMap((line) => {
    const [, pid, command] = /^\s*(\d+) (\/.*)$/.exec(line) ?? [];
    return /\/(Simulator|DeviceHub)\.app\/Contents\/MacOS\/\w+ -/.test(command ?? "") && command.endsWith(` ${MINE} ${udid}`) ? [Number(pid)] : [];
  });

/** End our copy. Killed, it has no chance to touch a simulator. */
export function hide(/** @type {string} */ udid) {
  for (const pid of viewers(udid)) spawnSync("kill", ["-KILL", String(pid)]);
}

/** Bring the window of our simulator to the front. Nothing does that for certain with one of several copies of an app, but a new one is always in front. */
export function show(/** @type {string} */ udid, /** @type {string} */ set) {
  const { app, hub } = viewer();
  hide(udid);
  const how = hub ? [`devices://device/open?id=${udid}`, "--args", "-shutdownStartedDevicesOnQuit", "NO"] : ["--args", "-DeviceSetPath", set];
  return run("open", ["-n", "-a", app, ...how, MINE, udid], { timeout: 60_000 });
}

/**
 * Which app is in front, for how many seconds nobody has touched this Mac, and how many windows
 * these processes have, also on other desktops or in the Dock. Needs no permission.
 */
export function attention(/** @type {number[]} */ pids) {
  // Lower ones are parts of the menu bar.
  const script = `ObjC.import("AppKit"); ObjC.import("CoreGraphics");
const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID)));
const own = windows.filter((w) => ${JSON.stringify(pids)}.includes(w.kCGWindowOwnerPID) && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Height > 100);
JSON.stringify({ front: front.isNil() ? 0 : front.processIdentifier, idle: $.CGEventSourceSecondsSinceLastEventType(0, 0xFFFFFFFF), windows: own.length })`;
  try {
    return /** @type {{ front: number, idle: number, windows: number }} */ (JSON.parse(spawnText("osascript", ["-l", "JavaScript", "-e", script])));
  } catch {
    return null;
  }
}

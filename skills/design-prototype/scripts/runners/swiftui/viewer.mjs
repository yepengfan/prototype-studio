// The app that shows a simulator's window. It is Apple's, and everybody on this Mac shares it,
// so it must never touch a simulator that somebody else has started.
//
// Xcode 27 has DeviceHub.app. It opens a window for one simulator, by its id, and when it quits
// it can shut down only what it started itself. The skill starts its simulator itself.
//
// Xcode 26 has Simulator.app. It opens a window for every simulator that is started, whoever did
// it, and quitting it shuts all of them down. So there the skill keeps its simulator in a folder of
// its own and starts a second Simulator.app that knows only that folder.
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

/** Process ids of the app that shows our simulator: on Xcode 26 only the one that knows nothing but our folder. */
export function viewers(/** @type {string} */ set) {
  const { stdout } = spawnSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 });
  return viewersIn(stdout ?? "", set);
}
/** Exported for the tests. @returns {number[]} */
export const viewersIn = (/** @type {string} */ list, /** @type {string} */ set) =>
  list.split("\n").flatMap((line) => {
    const [, pid, command] = /^\s*(\d+) (.*)$/.exec(line) ?? [];
    const ours = set ? command?.includes("/Simulator.app/Contents/MacOS/Simulator ") && command.includes(`-DeviceSetPath ${set} `) : command?.includes("/DeviceHub.app/Contents/MacOS/");
    return ours ? [Number(pid)] : [];
  });

/** Bring the window of our simulator to the front. */
export async function show(/** @type {string} */ udid, /** @type {string} */ set) {
  const { app } = viewer();
  if (!set) return run("open", ["-a", app, `devices://device/open?id=${udid}`], { timeout: 60_000 });
  // Nothing can bring one of several copies of an app to the front for certain, but a new one
  // always is. The simulator stays on meanwhile.
  for (const pid of viewers(set)) spawnSync("kill", ["-KILL", String(pid)]);
  return run("open", ["-n", "-a", app, "--args", "-DeviceSetPath", set, "-CurrentDeviceUDID", udid], { timeout: 60_000 });
}

/** Which app is in front, and for how many seconds nobody has touched this Mac. Needs no permission. */
export function attention() {
  const script = `ObjC.import("AppKit"); ObjC.import("CoreGraphics");
const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
JSON.stringify({ front: front.isNil() ? 0 : front.processIdentifier, idle: $.CGEventSourceSecondsSinceLastEventType(0, 0xFFFFFFFF) })`;
  try {
    return /** @type {{ front: number, idle: number }} */ (JSON.parse(spawnText("osascript", ["-l", "JavaScript", "-e", script])));
  } catch {
    return null;
  }
}

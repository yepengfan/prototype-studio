// Runners for SwiftUI on iPhone and on the Mac. Both build with Xcode's command line
// tools and hand the collection clickable screenshots. The iPhone flow is walked in a
// simulator of its own; a Mac app walks itself. Implements the interface in ../index.mjs.
import fs from "node:fs";
import { buildUse, removeBuilds } from "./build.mjs";
import { check } from "./checker.mjs";
import { openIphone, openMac, openUse, removeOpen } from "./open.mjs";
import { IPHONE, MAC } from "./platforms.mjs";
import { NAME, adoptSimulator, removeSimulator, simulatorUse } from "./simulator.mjs";
import { parametersIn } from "./source.mjs";
import { addSystem, create, describeComponents, discoverSystems, findComponents, prepare, setLibrary } from "./systems.mjs";
import { HOME, inWords as size, unavailable } from "./tools.mjs";
import { walk } from "./walk.mjs";

const both = (/** @type {string} */ platform) => ({
  platforms: [platform],
  kinds: ["apple", "project"],
  unavailable: () => unavailable(platform),
  prepare,
  discoverSystems: (/** @type {import("../index.mjs").Workspace} */ ws) => discoverSystems(ws, platform),
  addSystem: (/** @type {import("../index.mjs").Workspace} */ ws, /** @type {string} */ kind, /** @type {Record<string, any>} */ options) => addSystem(ws, platform, kind, options),
  setLibrary,
  findComponents,
  describeComponents,
  parametersOf: async (/** @type {import("../index.mjs").Workspace} */ _ws, /** @type {string} */ _system, /** @type {string} */ file, /** @type {string} */ name) => parametersIn(fs.readFileSync(file, "utf8"), name),
  create,
  check,
  walk,
});

/** @type {import("../index.mjs").Runner} */
export const iphone = {
  ...both(IPHONE),
  files: ["Flow.swift", "Data.swift", "the pages", "Walk.swift"],
  quickNote: "light mode only",
  open: openIphone,
  cannotOpen: () => (process.platform === "darwin" ? null : "not-mac"),
  storage: {
    async use(ws) {
      if (unavailable()) return { own: [], shared: [] };
      const [simulator, builds, apps] = [await simulatorUse(), buildUse(ws), openUse(ws, IPHONE)];
      return {
        own: [
          ...(builds.own.count ? [`Build files of checks and component lists (${builds.own.count}): ${size(builds.own.size)} in ${HOME}`] : []),
          ...(apps.own.count ? [`iPhone prototypes kept for "Open the app": ${apps.own.count}, ${size(apps.own.size)}`] : []),
        ],
        shared: [
          ...(simulator.count ? [`${simulator.count > 1 ? `${simulator.count} simulators` : "Simulator"} "${NAME}", for every iPhone check: ${size(simulator.size)}`] : []),
          ...(simulator.opening.count ? [`Simulator "${simulator.opening.name}", for "Open the app": ${size(simulator.opening.size)}`] : []),
          ...(builds.others.count ? [`Build files of other projects (${builds.others.count}): ${size(builds.others.size)}`] : []),
          ...(apps.others.count ? [`iPhone prototypes of other projects kept for "Open the app": ${apps.others.count}, ${size(apps.others.size)}`] : []),
        ],
        alone: simulator.others,
      };
    },
    async clean(ws, shared) {
      if (unavailable()) return;
      const kept = await removeBuilds(ws, shared);
      removeOpen(ws, IPHONE, shared);
      const busy = shared ? await removeSimulator() : [];
      if (kept.length) console.log(`Kept, because a check is using them: ${kept.join(", ")}`);
      if (busy.length) console.log(`Kept, because a prototype is open in it: the simulator ${busy.join(", ")}. Close its window and try again.`);
    },
    adopt: adoptSimulator,
  },
};

/** @type {import("../index.mjs").Runner} */
export const mac = {
  ...both(MAC),
  files: ["Flow.swift", "Data.swift", "the pages", "Walk.swift", "Windows.swift if it has more than one window", "Menus.swift if it has commands in the menu bar"],
  quickNote: "small window, light mode only",
  open: openMac,
  cannotOpen: () => (process.platform === "darwin" ? null : "not-mac"),
  storage: {
    async use(ws) {
      const { own, others } = openUse(ws, MAC);
      return {
        own: own.count ? [`Mac prototypes kept for "Open the app": ${own.count}, ${size(own.size)}`] : [],
        shared: others.count ? [`Mac prototypes of other projects kept for "Open the app": ${others.count}, ${size(others.size)}`] : [],
      };
    },
    async clean(ws, shared) {
      const busy = removeOpen(ws, MAC, shared);
      if (busy.length) console.log(`Kept, because they are open: ${busy.join(", ")}`);
    },
  },
};

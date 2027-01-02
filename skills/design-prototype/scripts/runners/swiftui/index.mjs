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
import { HOME, unavailable } from "./tools.mjs";
import { walk } from "./walk.mjs";

const size = (/** @type {number} */ megabytes) => (megabytes < 100 ? `${Math.ceil(megabytes)} MB` : `${(megabytes / 1000).toFixed(1)} GB`);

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
    async use() {
      if (unavailable()) return [];
      const [simulator, builds, apps] = [await simulatorUse(), buildUse(), openUse(IPHONE)];
      return [
        `${simulator.count > 1 ? `${simulator.count} simulators` : "Simulator"} "${NAME}": ${simulator.count ? size(simulator.size) : "not created"}`,
        ...(simulator.opening.count ? [`Simulator "${simulator.opening.name}" for "Open the app": ${size(simulator.opening.size)}`] : []),
        ...(apps.count ? [`iPhone prototypes kept for "Open the app": ${apps.count}, ${size(apps.size)}`] : []),
        ...simulator.others.map((other) => `Left alone, because nothing shows that this skill made it: the simulator ${other}`),
        `Build files of ${builds.count} recent checks: ${size(builds.size)} in ${HOME}`,
      ];
    },
    async clean() {
      if (unavailable()) return;
      const kept = await removeBuilds();
      removeOpen(IPHONE);
      const busy = await removeSimulator();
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
    async use() {
      const { count, size: used } = openUse(MAC);
      return count ? [`Mac prototypes kept for "Open the app": ${count}, ${size(used)}`] : [];
    },
    async clean() {
      const busy = removeOpen(MAC);
      if (busy.length) console.log(`Kept, because they are open: ${busy.join(", ")}`);
    },
  },
};

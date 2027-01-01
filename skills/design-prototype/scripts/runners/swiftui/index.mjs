// Runners for SwiftUI on iPhone and on the Mac. Both build with Xcode's command line
// tools and hand the collection clickable screenshots. The iPhone flow is walked in a
// simulator of its own; a Mac app walks itself. Implements the interface in ../index.mjs.
import { buildUse, removeBuilds } from "./build.mjs";
import { check } from "./checker.mjs";
import { open, openUse, removeOpen } from "./open.mjs";
import { IPHONE, MAC } from "./platforms.mjs";
import { NAME, adoptSimulator, removeSimulator, simulatorUse } from "./simulator.mjs";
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
  create,
  check,
  walk,
});

/** @type {import("../index.mjs").Runner} */
export const iphone = {
  ...both(IPHONE),
  files: ["Flow.swift", "Data.swift", "the pages", "Walk.swift"],
  quickNote: "light mode only",
  storage: {
    async use() {
      if (unavailable()) return [];
      const [simulator, builds] = [await simulatorUse(), buildUse()];
      return [
        `${simulator.count > 1 ? `${simulator.count} simulators` : "Simulator"} "${NAME}": ${simulator.count ? size(simulator.size) : "not created"}`,
        ...simulator.others.map((other) => `Left alone, because nothing shows that this skill made it: the simulator ${other}`),
        `Build files of ${builds.count} recent checks: ${size(builds.size)} in ${HOME}`,
      ];
    },
    async clean() {
      if (unavailable()) return;
      const kept = await removeBuilds();
      await removeSimulator();
      if (kept.length) console.log(`Kept, because a check is using them: ${kept.join(", ")}`);
    },
    adopt: adoptSimulator,
  },
};

/** @type {import("../index.mjs").Runner} */
export const mac = {
  ...both(MAC),
  files: ["Flow.swift", "Data.swift", "the pages", "Walk.swift", "Windows.swift if it has more than one window", "Menus.swift if it has commands in the menu bar"],
  quickNote: "small window, light mode only",
  open,
  cannotOpen: () => (process.platform === "darwin" ? null : "not-mac"),
  storage: {
    async use() {
      const { count, size: used } = openUse();
      return count ? [`Mac prototypes kept for "Open the app": ${count}, ${size(used)}`] : [];
    },
    async clean() {
      const busy = removeOpen();
      if (busy.length) console.log(`Kept, because they are open: ${busy.join(", ")}`);
    },
  },
};

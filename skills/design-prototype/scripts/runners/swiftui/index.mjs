// Runner for SwiftUI on iPhone. Builds with Xcode's command line tools, walks
// the flow in a simulator of its own, and hands the collection clickable
// screenshots. Implements the interface in ../index.mjs.
import { buildUse, removeBuilds } from "./build.mjs";
import { NAME, removeSimulator, simulatorUse } from "./simulator.mjs";
import { HOME, unavailable } from "./tools.mjs";

export { check } from "./checker.mjs";
export { addSystem, create, describeComponents, discoverSystems, findComponents, prepare, setLibrary } from "./systems.mjs";
export { quickNote, walk } from "./walk.mjs";
export { unavailable };

export const platforms = ["swiftui"];
export const kinds = ["apple", "project"];
export const files = ["Flow.swift", "Data.swift", "the pages", "Walk.swift"];

export const storage = {
  async use() {
    if (unavailable()) return [];
    const [simulator, builds] = [await simulatorUse(), buildUse()];
    return [
      `Simulator "${NAME}": ${simulator.count ? `${(simulator.size / 1000).toFixed(1)} GB` : "not created"}`,
      `Build files of ${builds.count} recent checks: ${(builds.size / 1000).toFixed(1)} GB in ${HOME}`,
    ];
  },
  async clean() {
    if (unavailable()) return;
    const kept = await removeBuilds();
    await removeSimulator();
    if (kept.length) console.log(`Kept, because a check is using them: ${kept.join(", ")}`);
  },
};

// Runner for everything that renders in a browser: web pages, and React Native
// through react-native-web. Implements the interface in ../index.mjs.
import fs from "node:fs";
import path from "node:path";
import { TEMPLATE_DIR, listFiles, prototypeDir } from "../../lib/workspace.mjs";

export { build } from "./build.mjs";
export { check } from "./checker.mjs";
export { describeComponents } from "./inventory.mjs";
export { addSystem, discoverSystems } from "./systems.mjs";
export { prepare } from "./tooling.mjs";
export { walk } from "./walk.mjs";

export const platforms = ["web", "mobile"];

/** Starter files. The agent replaces the pages; existing files are left alone. */
export function create(/** @type {import("../index.mjs").Workspace} */ ws, /** @type {import("../index.mjs").Prototype} */ info) {
  const source = path.join(TEMPLATE_DIR, "prototype");
  for (const file of listFiles(source)) {
    const target = path.join(prototypeDir(ws, info.id), path.relative(source, file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (!fs.existsSync(target)) fs.copyFileSync(file, target);
  }
}

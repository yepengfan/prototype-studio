// Runner for everything that renders in a browser: web pages, and React Native
// through react-native-web. Implements the interface in ../index.mjs.
import fs from "node:fs";
import path from "node:path";
import { TEMPLATE_DIR, listFiles, prototypeDir, readSystem } from "../../lib/workspace.mjs";
import { changesInProject } from "./find.mjs";
import * as inventory from "./inventory.mjs";

export { build as preview } from "./build.mjs";
export { check } from "./checker.mjs";
export { findComponents } from "./find.mjs";
export { addSystem, discoverSystems, setLibrary } from "./systems.mjs";
export { prepare } from "./tooling.mjs";
export { walk } from "./walk.mjs";

export const platforms = ["web", "mobile"];
export const kinds = ["shadcn", "paper", "npm", "project"];
export const files = ["the pages", "data.ts", "walk.mjs"];
export const unavailable = () => null;

export const parametersOf = inventory.parametersOf;

export async function describeComponents(/** @type {import("../index.mjs").Workspace} */ ws, /** @type {string} */ id, /** @type {string[]} */ names) {
  const list = await inventory.describeComponents(ws, id, names);
  const changes = names.length ? "" : await changesInProject(ws, readSystem(ws, id));
  return changes ? `${changes}\n\n${list}` : list;
}

/** Starter files. The agent replaces the pages; existing files are left alone. */
export function create(/** @type {import("../index.mjs").Workspace} */ ws, /** @type {import("../index.mjs").Prototype} */ info) {
  const source = path.join(TEMPLATE_DIR, "prototype");
  for (const file of listFiles(source)) {
    const target = path.join(prototypeDir(ws, info.id), path.relative(source, file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (!fs.existsSync(target)) fs.copyFileSync(file, target);
  }
}

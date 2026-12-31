import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { workspaceAt, writeJson } from "../skills/design-prototype/scripts/lib/workspace.mjs";

/** @param {Record<string, unknown>} [extra] */
export const info = (extra = {}) => ({
  id: "demo",
  name: "Demo",
  platform: "web",
  system: "shadcn",
  pages: [{ id: "home", title: "Home" }, { id: "detail", title: "Detail" }],
  flow: [{ from: "home", to: "detail", action: "open" }],
  missing: [],
  ...extra,
});

/** A throwaway project with one prototype, without installing anything. `close` ends what uses it before it is deleted. */
export function makeWorkspace(/** @type {import("node:test").TestContext} */ t, /** @type {Record<string, unknown>} */ extra = {}, /** @type {() => unknown} */ close = () => {}) {
  const project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-test-"));
  t.after(async () => {
    await close();
    fs.rmSync(project, { recursive: true, force: true });
  });
  const ws = workspaceAt(project);
  writeJson(path.join(ws.dir, "demo", "prototype.json"), info(extra));
  fs.writeFileSync(path.join(ws.dir, "demo", "flow.tsx"), "export default {};\n");
  return ws;
}

export const edit = (/** @type {import("../skills/design-prototype/scripts/lib/workspace.mjs").Workspace} */ ws, /** @type {string} */ text) =>
  fs.writeFileSync(path.join(ws.dir, "demo", "flow.tsx"), text);

// Runs the `skills` commands exactly as the README documents them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";

const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
export const DEFAULT_SOURCE = "yepengfan/prototype-studio#latest";

/** Without terminal input, and away from the real home folder. */
export function documented(/** @type {RegExp} */ pattern, /** @type {{ cwd: string, home: string, source?: string }} */ { cwd, home, source = DEFAULT_SOURCE }) {
  const line = readme.match(pattern)?.[0];
  assert.ok(line, `README has no command like ${pattern}`);
  if (line.includes(" add ")) assert.ok(line.includes(` ${DEFAULT_SOURCE} `), "the documented install follows the latest release");
  const [command, ...args] = line.split(" ").map((word) => (word === DEFAULT_SOURCE ? source : word));
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, HOME: home, DISABLE_TELEMETRY: "1" } });
  assert.equal(status, 0, `${line}\n${stdout}${stderr}`);
}
export const INSTALL = /^npx -y skills add .*$/m;
export const UPDATE = /npx -y skills update [^`]*/;
export const REMOVE = /npx -y skills remove [^`]*/;

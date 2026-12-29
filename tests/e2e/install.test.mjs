// Installs the skill into an empty project with the command from the README and
// uses only the installed copy. PROTO_INSTALL_SOURCE is the GitHub source to
// install in CI; without it, this working tree is installed.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { INSTALL, REMOVE, documented } from "../documented.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const temporary = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-install-"));
const project = path.join(temporary, "project");
const home = path.join(temporary, "home");
for (const dir of [project, home]) fs.mkdirSync(dir);
after(() => fs.rmSync(temporary, { recursive: true, force: true }));

/** @param {string} command @param {string[]} args */
function run(command, args) {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(status, 0, `${command} ${args.join(" ")}\n${stdout}${stderr}`);
  return stdout;
}

const proto = (/** @type {string[]} */ ...args) => run(process.execPath, [".claude/skills/design-prototype/scripts/proto.mjs", ...args]);

test("the documented command installs a complete, working skill", () => {
  documented(INSTALL, { cwd: project, home, source: process.env.PROTO_INSTALL_SOURCE ?? repo });

  const source = "skills/design-prototype";
  const expected = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "."], { cwd: path.join(repo, source), encoding: "utf8" }).trim().split("\n").sort();
  for (const folder of [".agents", ".claude"]) {
    const installed = path.join(project, folder, source);
    const files = fs.readdirSync(installed, { recursive: true, encoding: "utf8" }).filter((file) => fs.statSync(path.join(installed, file)).isFile());
    assert.deepEqual(files.sort(), expected, `${folder} holds the skill and nothing else`);
    for (const file of expected) assert.deepEqual(fs.readFileSync(path.join(installed, file)), fs.readFileSync(path.join(repo, source, file)), file);
  }

  assert.match(proto("--version"), /^\d+\.\d+\.\d+\n$/);
  assert.match(proto("systems"), /\* \[web\] shadcn/);
  proto("add-system", "shadcn");
  proto("create", "hello", "--name", "Hello", "--platform", "web", "--system", "shadcn");
  const dir = path.join(project, ".prototypes/hello");
  const info = JSON.parse(fs.readFileSync(path.join(dir, "prototype.json"), "utf8"));
  info.pages.push({ id: "done", title: "Done" });
  info.flow.push({ from: "home", to: "done", action: "Continue" });
  fs.writeFileSync(path.join(dir, "prototype.json"), JSON.stringify(info));
  fs.writeFileSync(path.join(dir, "flow.tsx"), 'import { defineFlow } from "@prototype/runtime";\nimport { Done, Home } from "./pages/home";\nexport default defineFlow({ start: "home", pages: { home: Home, done: Done } });\n');
  fs.writeFileSync(path.join(dir, "pages/home.tsx"), `import { useNav } from "@prototype/runtime";
import { Button } from "@/components/ui/button";
export function Home() {
  const nav = useNav();
  return <Button onClick={() => nav.go("done")}>Continue</Button>;
}
export const Done = () => <p>Done</p>;
`);
  fs.writeFileSync(path.join(dir, "walk.mjs"), 'export default async function walk({ page, reached }) {\n  await page.getByRole("button", { name: "Continue" }).click();\n  await reached("done");\n}\n');
  assert.match(proto("check", "hello"), /Walkthrough passed[^]*"hello" is in the collection/);

  documented(REMOVE, { cwd: project, home });
  assert.equal(fs.existsSync(path.join(project, ".agents", source)), false);
  assert.ok(fs.existsSync(path.join(dir, "prototype.json")), "prototypes survive an uninstall");
});

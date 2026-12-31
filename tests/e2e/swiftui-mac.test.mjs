// TEMPORARY. Asks macOS 26 what it does with a press on a view that only SwiftUI draws. The real tests come back with the next commit.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "probe-"));
const [skill, project] = [path.join(root, "skill"), path.join(root, "project")];
fs.cpSync(path.join(repo, "skills/design-prototype"), skill, { recursive: true });
fs.appendFileSync(path.join(skill, "template/swiftui/mac/MacWalk.swift"), fs.readFileSync(path.join(repo, "tests/e2e/mac/probe.swift.txt")));
fs.mkdirSync(project);
for (const source of execFileSync("git", ["ls-files", "examples/calendar"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
  const target = path.join(project, path.relative("examples/calendar", source));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(repo, source), target);
}
fs.cpSync(path.join(repo, "tests/e2e/mac/bench"), path.join(project, ".prototypes/bench"), { recursive: true });
fs.writeFileSync(path.join(project, ".prototypes/bench/Walk.swift"), 'import SwiftUI\nnonisolated func walk(_ walk: Walk) throws {\n    try walk.click("Plan")\n    try walk.page("plan")\n    try walk.probe()\n}\n');
const { stdout, stderr } = spawnSync(process.execPath, [path.join(skill, "scripts/proto.mjs"), "check", "bench", "--light", "--project", project], { encoding: "utf8", maxBuffer: 1e8, env: { ...process.env, PROTO_SWIFTUI_HOME: path.join(root, "home") } });
console.log(stdout + stderr);
process.exit(1);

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
// Only on this throwaway machine: let macOS write a report about a crash.
const desk = path.join(skill, "template/swiftui/mac/Desk.swift");
fs.writeFileSync(desk, fs.readFileSync(desk, "utf8").replace(/^.*for reason in \[SIGTRAP.*$/m, ""));
for (const stage of (process.env.PROBE_STAGES ?? "0,2,4,12,14,15,16,17,18,19").split(",")) {
  fs.writeFileSync(path.join(project, ".prototypes/bench/Walk.swift"), `import SwiftUI\nnonisolated func walk(_ walk: Walk) throws {\n    try walk.click("Plan")\n    try walk.page("plan")\n    try walk.probe(${stage})\n}\n`);
  const { stdout, stderr } = spawnSync(process.execPath, [path.join(skill, "scripts/proto.mjs"), "check", "bench", "--light", "--project", project], { encoding: "utf8", maxBuffer: 1e8, env: { ...process.env, PROTO_SWIFTUI_HOME: path.join(root, "home") } });
  console.log(`######## stage ${stage}\n${(stdout + stderr).split("\n").filter((line) => !line.startsWith("warn")).join("\n")}`);
}
const reports = path.join(os.homedir(), "Library/Logs/DiagnosticReports");
for (const name of fs.existsSync(reports) ? fs.readdirSync(reports).filter((name) => name.startsWith("Prototype")).slice(0, 4) : []) {
  const [, ...body] = fs.readFileSync(path.join(reports, name), "utf8").split("\n");
  const report = JSON.parse(body.join("\n"));
  const thread = report.threads[report.faultingThread];
  console.log("######## crash", name, JSON.stringify(report.exception), JSON.stringify(report.asi), JSON.stringify(report.lastExceptionBacktrace?.slice(0, 14).map((/** @type {any} */ f) => f.symbol)), "\n", thread.frames.slice(0, 18).map((/** @type {any} */ f) => f.symbol).join("\n "));
}
process.exit(1);

// The decisions CI makes about GitHub's Macs. ci-runs.json holds real runs of this
// repository, as the API returned them, cut down to the fields that matter.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { changedInMerge, macJobs } from "../scripts/mac-jobs.mjs";
import { decide } from "../scripts/restart-ci.mjs";

/** @type {Record<string, { run: any, jobs: any[] }>} */
const runs = JSON.parse(fs.readFileSync(new URL("ci-runs.json", import.meta.url), "utf8"));
const pull = (draft = false) => ({ pull_request: { draft } });
/** The same run, while its pull request is still open. */
const open = (/** @type {any} */ run, more = {}) => ({ ...run, pull_requests: [{ number: 1 }], ...more });

test("the Mac jobs always run on main", () => {
  const never = () => assert.fail("must not depend on the files");
  assert.equal(macJobs("push", { ref: "refs/heads/main" }, never).run, true);
});

test("the Mac jobs wait until a pull request is ready for review", () => {
  assert.deepEqual([true, false].map((draft) => macJobs("pull_request", pull(draft), () => ["package.json"]).run), [false, true]);
});

test("only documentation skips the Mac jobs", () => {
  const runsFor = (/** @type {string[]} */ ...files) => macJobs("pull_request", pull(), () => files).run;
  assert.equal(runsFor("README.md", "docs/swiftui.png"), false);
  for (const file of ["skills/design-prototype/SKILL.md", "skills/design-prototype/references/swiftui.md", "tests/server.test.mjs", "tests/docs/a.md", "package-lock.json", "examples/garden/App/GardenApp.swift", ".github/workflows/ci.yml", "scripts/mac-jobs.mjs", "something-new"]) {
    assert.equal(runsFor("README.md", file), true, file);
  }
  assert.equal(runsFor(), true, "nothing found is no reason to skip");
});

test("the changed files are those of the pull request, also where a file was moved from", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "proto-ci-"));
  t.after(() => fs.rmSync(cwd, { recursive: true }));
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
  const commit = (/** @type {string} */ file, text = file) => {
    fs.writeFileSync(path.join(cwd, file), text);
    git("add", "-A");
    git("commit", "-qm", file);
  };
  git("init", "-qb", "main");
  commit("tool.mjs", "one long enough line\n".repeat(9));
  git("checkout", "-qb", "work");
  fs.mkdirSync(path.join(cwd, "docs"));
  fs.renameSync(path.join(cwd, "tool.mjs"), path.join(cwd, "docs/tool.mjs"));
  commit("Größe.md");
  git("checkout", "-q", "main");
  commit("only-on-main.mjs");
  git("merge", "-q", "--no-edit", "work");
  assert.deepEqual(changedInMerge(cwd).sort(), ["Größe.md", "docs/tool.mjs", "tool.mjs"]);
});

test("a run whose only problem is a missing machine is restarted, three times at most", () => {
  for (const name of ["noMachine", "noMachineOnce", "noMachineTwice"]) assert.equal(decide(open(runs[name].run), runs[name].jobs, []).restart, true, name);
  const { run, jobs } = runs.noMachine;
  const push = { ...run, event: "push", pull_requests: [] };
  for (const which of [open(run), push]) assert.deepEqual([1, 2, 3, 4, 5].map((run_attempt) => decide({ ...which, run_attempt }, jobs, []).restart), [true, true, true, false, false]);
});

test("nothing else is restarted", () => {
  for (const name of ["failedTest", "mixed", "replaced", "replacedAfterNoMachine"]) {
    const { restart, reason } = decide(open(runs[name].run), runs[name].jobs, []);
    assert.equal(restart, false, `${name}: ${reason}`);
  }
  // A time limit ends a job as cancelled too, but a machine had run it.
  const { run, jobs } = runs.noMachine;
  const late = jobs.map((job) => (job.name === "swiftui" ? { ...job, runner_id: 7, steps: [{ name: "Set up job", conclusion: "success" }] } : job));
  assert.equal(decide(open(run), late, []).restart, false);
  assert.equal(decide(open(run, { status: "in_progress", conclusion: null }), jobs, []).restart, false);
});

test("a run that is no longer the newest of an open pull request is left alone", () => {
  const { run, jobs } = runs.noMachine;
  const restarts = (/** @type {any} */ which, /** @type {any[]} */ others) => decide(which, jobs, others).restart;
  assert.equal(restarts(open(run), [{ ...run, id: run.id + 1 }]), false);
  assert.equal(restarts(open(run), [run, { ...run, id: run.id - 1 }, { ...run, id: run.id + 1, head_repository: { id: 5 } }]), true);
  assert.equal(restarts({ ...run, pull_requests: [] }, []), false, "closed");
  assert.equal(restarts({ ...run, pull_requests: [], head_repository: { id: 5 } }, []), true, "GitHub lists no pull requests for a fork");
  // Every merge has its own run, and none of them replaces another.
  assert.equal(restarts({ ...run, event: "push", pull_requests: [] }, [{ ...run, id: run.id + 1 }]), true);
});

test("the restart asks GitHub for the facts and restarts the failed jobs once", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "proto-ci-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  /** @type {string[]} */
  let asked = [];
  let shown = runs.noMachine;
  const server = http.createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    assert.equal(request.headers.authorization, "Bearer secret");
    const { pathname } = new URL(request.url ?? "", "http://localhost");
    const answer = request.method === "POST" ? {} : pathname.endsWith("/jobs") ? { jobs: shown.jobs } : pathname.includes("/workflows/") ? { workflow_runs: [shown.run] } : open(shown.run, { head_branch: "a&b/$(c)" });
    response.writeHead(request.method === "POST" ? 201 : 200).end(JSON.stringify(answer));
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  const file = (/** @type {string} */ name) => path.join(folder, name);
  const start = () => new Promise((resolve, reject) => {
    fs.writeFileSync(file("event"), JSON.stringify({ workflow_run: shown.run }));
    const env = { ...process.env, GITHUB_API_URL: `http://127.0.0.1:${port}`, GITHUB_REPOSITORY: "o/r", GITHUB_EVENT_PATH: file("event"), GITHUB_STEP_SUMMARY: file("summary"), GH_TOKEN: "secret" };
    execFile(process.execPath, [fileURLToPath(new URL("../scripts/restart-ci.mjs", import.meta.url))], { env }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });

  const { id, workflow_id } = shown.run;
  assert.match(await start(), /^::notice title=CI restarted::.*2 job\(s\)\. Restart 1 of 3/);
  assert.deepEqual(asked, [
    `GET /repos/o/r/actions/runs/${id}`,
    `GET /repos/o/r/actions/runs/${id}/jobs?per_page=100`,
    `GET /repos/o/r/actions/workflows/${workflow_id}/runs?per_page=20&event=pull_request&branch=a%26b%2F%24%28c%29`,
    `POST /repos/o/r/actions/runs/${id}/rerun-failed-jobs`,
  ]);

  shown = runs.failedTest;
  asked = [];
  assert.match(await start(), /^::notice title=CI not restarted::/);
  assert.equal(asked.some((line) => line.startsWith("POST")), false);
  assert.match(fs.readFileSync(file("summary"), "utf8"), /CI restarted[^]*CI not restarted/);
});

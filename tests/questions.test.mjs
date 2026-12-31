import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { addAnswer, addQuestion, threadsOf } from "../skills/design-prototype/scripts/lib/questions.mjs";
import { describe } from "../skills/design-prototype/scripts/lib/report.mjs";
import { addReview, readHistory, resubmit, statusOf } from "../skills/design-prototype/scripts/lib/reviews.mjs";
import { isListening, markTold, newsFor, readTold, waitForNews } from "../skills/design-prototype/scripts/lib/waiting.mjs";
import { infoProblems, infoWarnings, markChecked, revisionOf, writeJson } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { edit, info, makeWorkspace } from "./helpers.mjs";

/** @typedef {import("../skills/design-prototype/scripts/lib/workspace.mjs").Workspace} Workspace */
const cli = fileURLToPath(new URL("../skills/design-prototype/scripts/proto.mjs", import.meta.url));
const pages = [{ id: "home", title: "Home", states: [{ id: "empty", title: "Empty" }] }, { id: "detail", title: "Detail" }];

const ask = (/** @type {Workspace} */ ws, /** @type {Record<string, unknown>} */ body = {}) => addQuestion(ws, "demo", { page: "home", text: "How do I add one?", revision: revisionOf(ws, "demo"), ...body });
const review = (/** @type {Workspace} */ ws, /** @type {string} */ verdict) => addReview(ws, "demo", { verdict, revision: revisionOf(ws, "demo"), comments: verdict === "changes" ? [{ page: null, text: "Bigger" }] : [] });
const status = (/** @type {Workspace} */ ws) => statusOf(readHistory(ws, "demo"), revisionOf(ws, "demo"));

test("questions and answers never change the status", (t) => {
  const ws = makeWorkspace(t, { pages });
  const talk = () => {
    ask(ws);
    addAnswer(ws, "demo", threadsOf(readHistory(ws, "demo")).at(-1)?.id ?? "", { text: "Press the button" });
  };
  talk();
  assert.equal(status(ws), "pending");
  review(ws, "changes");
  talk();
  assert.equal(status(ws), "changes");
  // The agent can still answer the review, although a question came later.
  edit(ws, "export default { v: 2 };\n");
  markChecked(ws, "demo");
  resubmit(ws, "demo", "Bigger now");
  talk();
  assert.equal(status(ws), "pending");
  review(ws, "approved");
  talk();
  assert.equal(status(ws), "approved");
  edit(ws, "export default { v: 3 };\n");
  assert.equal(status(ws), "pending", "an approval still covers only what was approved");
});

test("a conversation stays open until its last question is answered", (t) => {
  const ws = makeWorkspace(t, { pages });
  ask(ws, { state: "empty" });
  ask(ws, { thread: "q1", text: "And how do I remove it?", page: undefined });
  addAnswer(ws, "demo", "q1", { text: "With the plus button" });
  const [thread] = threadsOf(readHistory(ws, "demo"));
  assert.deepEqual([thread.open, thread.last, thread.state, thread.messages.length], [true, "q2", "empty", 3], "an answer must not hide what was asked meanwhile");
  addAnswer(ws, "demo", "q2", { text: "Not built yet", suggest: "Add a Delete button" });
  assert.equal(threadsOf(readHistory(ws, "demo"))[0].open, false);
  assert.throws(() => addAnswer(ws, "demo", "q9", { text: "x" }), /no question "q9".*q1, q2/);
  assert.throws(() => addAnswer(ws, "demo", "q1", { text: " " }), /Write the answer/);
});

test("a question keeps the version it was asked about, and older versions may still be asked about", (t) => {
  const ws = makeWorkspace(t, { pages });
  const seen = revisionOf(ws, "demo");
  writeJson(path.join(ws.dir, "demo", "prototype.json"), info({ pages: [pages[0]], flow: [] }));
  ask(ws, { revision: seen });
  assert.equal(threadsOf(readHistory(ws, "demo"))[0].revision, seen);
  assert.match(describe(ws, "demo"), /asked about an earlier version/);
  assert.throws(() => ask(ws, { revision: seen, page: "detail" }), /STALE/, "that page is gone");
  assert.throws(() => ask(ws, { page: "detail" }), /unknown page/);
  for (const revision of [undefined, "x", "../../etc/passwd"]) assert.throws(() => ask(ws, { revision }), /Unknown version/);
  assert.throws(() => ask(ws, { thread: "q7" }), /Unknown question/);
});

test("review files of older versions keep working", (t) => {
  const ws = makeWorkspace(t);
  const at = "2026-01-01T10:00:00.000Z";
  writeJson(path.join(ws.dir, "reviews", "demo.json"), { history: [{ type: "review", at, revision: "0", verdict: "changes", comments: [{ page: "home", text: "Old" }] }] });
  assert.equal(status(ws), "changes");
  ask(ws);
  assert.deepEqual(readHistory(ws, "demo").map((e) => e.type), ["review", "question"]);
  assert.equal(status(ws), "changes");
});

test("the page and the agent can write at the same moment", async (t) => {
  const ws = makeWorkspace(t);
  ask(ws);
  const answers = Array.from({ length: 6 }, (_, i) => new Promise((resolve) => execFile(process.execPath, [cli, "answer", "demo", "q1", "--text", `A${i}`, "--project", ws.project], (error) => resolve(error))));
  const timer = setInterval(() => ask(ws), 5);
  assert.deepEqual(await Promise.all(answers), Array(6).fill(null));
  clearInterval(timer);
  const history = readHistory(ws, "demo");
  assert.equal(history.filter((e) => e.type === "answer").length, 6);
  const ids = history.flatMap((e) => (e.type === "question" ? e.id : []));
  assert.ok(ids.length > 6);
  assert.deepEqual(ids, ids.map((_, i) => `q${i + 1}`), "none lost, none twice");
});

test("news is what the user sent and no agent has seen", (t) => {
  const ws = makeWorkspace(t);
  review(ws, "approved");
  markTold(ws, []);
  assert.deepEqual(newsFor(ws), [], "an approval from before anyone listened is settled");
  ask(ws);
  assert.deepEqual(newsFor(ws).flatMap((n) => n.requests.map((r) => r.key)), ["q1"]);
  markTold(ws, newsFor(ws));
  assert.deepEqual([newsFor(ws), readTold(ws).demo], [[], ["review-0", "q1"]]);
  review(ws, "approved");
  assert.equal(newsFor(ws).length, 1);
  // Something wrong in one prototype does not hide the others, and is not forgotten.
  const file = path.join(ws.dir, "demo", "prototype.json");
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, "{");
  assert.deepEqual(newsFor(ws), []);
  markTold(ws, []);
  fs.writeFileSync(file, text);
  assert.deepEqual(newsFor(ws).flatMap((n) => n.requests.map((r) => r.key)), ["review-2"]);
});

test("how to use is optional, short, and missed by the check", () => {
  const page = (/** @type {unknown} */ howTo) => info({ pages: [{ id: "home", title: "Home", howTo, states: [{ id: "empty", title: "Empty", howTo }] }], flow: [] });
  for (const good of [undefined, ["Click it"], ["a", { text: "Drag it", appOnly: true }, "c"]]) assert.deepEqual(infoProblems(page(good), "demo"), []);
  for (const bad of ["Click it", [], [""], ["a", "b", "c", "d"], ["x".repeat(201)], [{ text: "a", appOnly: "yes" }], [null]]) assert.equal(infoProblems(page(bad), "demo").length, 2, JSON.stringify(bad));
  const warnings = (/** @type {unknown} */ howTo, live = false) => infoWarnings(/** @type {any} */ (page(howTo)), live);
  assert.match(warnings(undefined)[0], /how to use: home/);
  assert.deepEqual(warnings(["Click it", { text: "Drag it", appOnly: true }]), []);
  assert.match(warnings([{ text: "Drag it", appOnly: true }], true)[0], /appOnly/);
});

// ---- The waiting command ----

/** Everything a real session has, but the browser. @param {import("node:test").TestContext} t */
async function session(t) {
  const ws = makeWorkspace(t, { platform: "swiftui-mac", system: "apple-mac" }, () => proto("stop").ended); // Its page needs no packages.
  markChecked(ws, "demo");
  const proto = (/** @type {string[]} */ ...args) => run(t, process.execPath, [cli, ...args, "--project", ws.project]);
  assert.match((await proto("serve").ended).out, /Collection: http/);
  return {
    ws,
    proto,
    wait: (/** @type {string[]} */ ...args) => proto("wait", ...args),
    async restart() {
      process.kill(JSON.parse(fs.readFileSync(path.join(ws.cache, "server.json"), "utf8")).pid, "SIGTERM");
      await until(() => !fs.existsSync(path.join(ws.cache, "server.json")), "the server is gone");
      assert.match((await proto("serve").ended).out, /Collection: http/);
    },
  };
}

function run(/** @type {import("node:test").TestContext} */ t, /** @type {string} */ command, /** @type {string[]} */ args) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => child.kill("SIGKILL"));
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => (out += text));
  /** @type {Promise<{ code: number | null, out: string }>} */
  const ended = new Promise((resolve) => child.on("close", (code) => resolve({ code, out })));
  return { child, ended };
}

async function until(/** @type {() => unknown} */ ok, /** @type {string} */ what) {
  for (let i = 0; i < 100; i++) {
    if (ok()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(what);
}

test("wait ends with the question, tells once, and survives a server restart", async (t) => {
  const { ws, wait, restart } = await session(t);
  const first = wait();
  await until(() => isListening(ws), "it listens");
  await restart();
  assert.equal(first.child.exitCode, null);
  ask(ws, { text: "How do I add one?\nI see no button" });
  const { code, out } = await first.ended;
  assert.equal(code, 0, out);
  assert.match(out, /question about page home \(Home\)\n {4}q1: How do I add one\?\n {6}I see no button\n {6}<- open\. answer demo q1 --text/);
  assert.match(out, /read the prototype's code/);
  assert.deepEqual([isListening(ws), readTold(ws)], [false, { demo: ["q1"] }]);

  // What is sent while nobody waits is there at once the next time, and only that.
  review(ws, "changes");
  const second = await wait().ended;
  assert.match(second.out, /Bigger/);
  assert.doesNotMatch(second.out, /q1/);
  const third = wait();
  await until(() => isListening(ws), "nothing is new");
  review(ws, "approved");
  assert.match((await third.ended).out, /demo \(Demo\): approved/);
});

test("wait ends on stop, when another takes over, on a signal and after its time", async (t) => {
  const { ws, wait, proto } = await session(t);
  const first = wait();
  await until(() => isListening(ws), "it listens");
  const second = wait();
  assert.match((await first.ended).out, /another wait has taken over/);
  assert.equal(isListening(ws), true);
  assert.match((await proto("stop").ended).out, /Stopped/);
  assert.notEqual(second.child.exitCode, null, "stop returns when it is gone");
  assert.match((await second.ended).out, /page was stopped/);
  assert.equal(isListening(ws), false);
  assert.match((await wait().ended).out, /not running.*serve/);
  await proto("serve").ended;

  const third = wait();
  await until(() => isListening(ws), "it listens again");
  third.child.kill("SIGTERM");
  await third.ended;
  assert.equal(isListening(ws), false);
  assert.match((await wait("--minutes", "0.01").ended).out, /Do not start again/);
  assert.equal((await wait("--minutes", "soon").ended).code, 2);
});

test("stop at any moment ends wait without an error", async (t) => {
  const { ws } = await session(t);
  const { utimesSync } = fs;
  // Right between its look at the file and its touch.
  t.mock.method(fs, "utimesSync", (/** @type {Parameters<typeof utimesSync>} */ ...args) => {
    fs.rmSync(args[0], { force: true });
    utimesSync(...args);
  });
  assert.deepEqual(await waitForNews(ws, 1), { end: "stopped" });
});

test("wait ends when the agent that started it was killed", { skip: process.platform === "win32" }, async (t) => {
  const { ws } = await session(t);
  // As Claude Code does: the agent starts a shell, and the shell runs the command.
  const file = path.join(ws.project, "agent.mjs");
  fs.writeFileSync(file, 'import { spawn } from "node:child_process";\nspawn("/bin/sh", ["-c", process.argv[2]], { stdio: "ignore", detached: true });\nsetInterval(() => {}, 1000);\n');
  const agent = run(t, process.execPath, [file, `"${process.execPath}" "${cli}" wait --project "${ws.project}"; true`]);
  await until(() => isListening(ws), "it listens");
  const { pid } = JSON.parse(fs.readFileSync(path.join(ws.cache, "waiting.json"), "utf8"));
  agent.child.kill("SIGKILL");
  await until(() => {
    try {
      return !process.kill(pid, 0);
    } catch {
      return true;
    }
  }, "nothing is left behind");
  assert.equal(isListening(ws), false);
});

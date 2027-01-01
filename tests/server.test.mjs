import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { addAnswer } from "../skills/design-prototype/scripts/lib/questions.mjs";
import { readHistory } from "../skills/design-prototype/scripts/lib/reviews.mjs";
import { startCollection } from "../skills/design-prototype/scripts/lib/server.mjs";
import { markChecked, revisionOf } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { edit, makeWorkspace } from "./helpers.mjs";

/** Raw request, because fetch normalises paths and forbids setting Host or Origin. */
const send = (/** @type {string} */ url, /** @type {string} */ target, /** @type {http.RequestOptions} */ options = {}, /** @type {unknown} */ body = undefined) =>
  new Promise((/** @type {(value: { status: number, text: string, headers: http.IncomingHttpHeaders }) => void} */ resolve, reject) => {
    const { hostname, port } = new URL(url);
    const request = http.request({ hostname, port, path: target, ...options }, (response) => {
      let text = "";
      response.setEncoding("utf8").on("data", (chunk) => (text += chunk)).on("end", () => resolve({ status: response.statusCode ?? 0, text, headers: response.headers }));
    });
    request.on("error", reject);
    request.end(typeof body === "string" ? body : body && JSON.stringify(body));
  });

async function start(/** @type {import("node:test").TestContext} */ t, /** @type {Record<string, unknown>} */ extra = {}) {
  const ws = makeWorkspace(t, extra);
  markChecked(ws, "demo");
  const screens = path.join(ws.dir, "demo", "screens", "desktop");
  fs.mkdirSync(screens, { recursive: true });
  fs.writeFileSync(path.join(screens, "home.png"), "png");
  const server = await startCollection(ws);
  t.after(() => server.close());
  const origin = server.url.slice(0, -1);
  const { token } = JSON.parse((await send(server.url, "/api/collection")).text);
  const open = (/** @type {Record<string, string | undefined>} */ headers = {}, target = "/api/prototypes/demo/open", /** @type {Record<string, unknown>} */ body = {}) => {
    const all = Object.entries({ origin, "x-prototype-token": token, "content-type": "application/json", ...headers }).filter((entry) => entry[1] !== undefined);
    return send(server.url, target, { method: "POST", headers: Object.fromEntries(all) }, { revision: revisionOf(ws, "demo"), ...body });
  };
  const review = (/** @type {Record<string, unknown>} */ body = {}, /** @type {Record<string, string>} */ headers = {}, id = "demo") =>
    send(server.url, `/api/prototypes/${id}/reviews`, { method: "POST", headers: { origin, "x-prototype-token": token, "content-type": "application/json", ...headers } }, { verdict: "changes", revision: revisionOf(ws, "demo"), comments: [{ page: "home", text: "Fix it" }], ...body });
  const ask = (/** @type {Record<string, unknown>} */ body = {}, /** @type {Record<string, string>} */ headers = {}, id = "demo") =>
    send(server.url, `/api/prototypes/${id}/questions`, { method: "POST", headers: { origin, "x-prototype-token": token, "content-type": "application/json", ...headers } }, { revision: revisionOf(ws, "demo"), page: "home", text: "How do I add one?", ...body });
  return { ws, server, origin, review, open, ask };
}

test("both servers bind to loopback only", async (t) => {
  const { server } = await start(t);
  for (const url of [server.url, server.previewUrl]) assert.equal(new URL(url).hostname, "127.0.0.1");
  const outside = Object.values(os.networkInterfaces()).flat().find((address) => address?.family === "IPv4" && !address.internal);
  if (!outside) return t.diagnostic("no external interface to test against");
  await assert.rejects(send(`http://${outside.address}:${server.port}/`, "/", { timeout: 2000 }));
});

test("the collection lists checked prototypes from their info files", async (t) => {
  const { ws, server } = await start(t);
  fs.cpSync(path.join(ws.dir, "demo"), path.join(ws.dir, "draft"), { recursive: true });
  fs.writeFileSync(path.join(ws.dir, "draft", "prototype.json"), fs.readFileSync(path.join(ws.dir, "demo", "prototype.json"), "utf8").replace('"demo"', '"draft"').replace(/,\s*"checked": \{[^}]*\}/, ""));
  fs.mkdirSync(path.join(ws.dir, "bad"));
  fs.writeFileSync(path.join(ws.dir, "bad", "prototype.json"), "{");
  const data = JSON.parse((await send(server.url, "/api/collection")).text);
  assert.deepEqual(data.prototypes.map((/** @type {any} */ p) => [p.id, p.status, p.screens.desktop]), [["demo", "pending", ["home"]]]);
  assert.equal(data.broken[0].id, "bad");
});

test("a review from the page is stored in the project", async (t) => {
  const { ws, review } = await start(t);
  const response = await review();
  assert.equal(response.status, 201);
  assert.equal(JSON.parse(response.text).prototypes[0].status, "changes");
  assert.deepEqual(readHistory(ws, "demo").map((e) => e.type === "review" && e.comments), [[{ page: "home", text: "Fix it" }]]);
});

test("cross-origin writes are rejected", async (t) => {
  const { ws, server, review } = await start(t);
  const preview = server.previewUrl.slice(0, -1);
  for (const origin of ["https://evil.example", "null", preview, `http://localhost:${server.port}`]) assert.equal((await review({}, { origin })).status, 403, origin);
  const { hostname, port } = new URL(server.url);
  const noOrigin = await send(server.url, "/api/prototypes/demo/reviews", { method: "POST", hostname, port, headers: { "content-type": "application/json" } }, {});
  assert.equal(noOrigin.status, 403);
  assert.equal((await review({}, { "content-type": "text/plain" })).status, 415);
  assert.equal((await send(server.previewUrl, "/api/prototypes/demo/reviews", { method: "POST", headers: { origin: preview } })).status, 405);
  assert.deepEqual(readHistory(ws, "demo"), []);
});

test("a write without this server's token is rejected", async (t) => {
  const { ws, review } = await start(t);
  const other = await start(t);
  const { token } = JSON.parse((await send(other.server.url, "/api/collection")).text);
  for (const wrong of ["", "x", token, `${token}0`]) assert.equal((await review({}, { "x-prototype-token": wrong })).status, 403);
  assert.deepEqual(readHistory(ws, "demo"), []);
});

test("opening an app is as protected as approving, and takes nothing but a known id", async (t) => {
  const { server, open } = await start(t, { platform: "swiftui-mac", system: "apple-mac" });
  for (const origin of ["https://evil.example", "null", server.previewUrl.slice(0, -1), undefined]) assert.equal((await open({ origin })).status, 403, String(origin));
  for (const token of ["", "0".repeat(64), undefined]) assert.equal((await open({ "x-prototype-token": token })).status, 403);
  assert.equal((await open({ "content-type": "text/plain" })).status, 415);
  assert.equal((await send(server.url, "/api/prototypes/demo/open")).status, 404, "a plain link must not open anything");
  for (const id of ["other", "..%2Fdemo", "%2FApplications%2FCalculator.app", "demo%00", "demo%20--args", "systems", ".cache"]) assert.equal((await open({}, `/api/prototypes/${id}/open`)).status, 404, id);
  for (const target of ["/api/prototypes/../../demo/open", "/api/prototypes/%2e%2e/open"]) assert.equal((await open({}, target)).status, 405, target);
  assert.equal((await open({}, undefined, { revision: "old" })).status, 409);
  // The request is fine now, but this prototype was never checked, or this is not a Mac. A path in the request changes nothing.
  const allowed = await open({}, undefined, { path: "/System/Applications/Calculator.app", command: "open -a Calculator" });
  assert.equal(allowed.status, 409);
  assert.equal(JSON.parse(allowed.text).code, process.platform === "darwin" ? "unchecked" : "not-mac");
  const [shown] = JSON.parse((await send(server.url, "/api/collection")).text).prototypes;
  assert.equal(shown.open, process.platform === "darwin" ? "yes" : "not-mac");
});

test("an iPhone prototype is opened by its id too, and every page sees that it is being opened", async (t) => {
  const { ws, server, open } = await start(t, { platform: "swiftui", system: "apple" });
  assert.equal((await open({ origin: "https://evil.example" })).status, 403);
  assert.equal((await open({ "x-prototype-token": "" })).status, 403);
  assert.equal((await open({}, "/api/prototypes/other/open")).status, 404);
  const allowed = await open({}, undefined, { simulator: "booted", command: "open -a Calculator" });
  assert.equal(allowed.status, 409);
  assert.equal(JSON.parse(allowed.text).code, process.platform === "darwin" ? "unchecked" : "not-mac");
  const collection = async () => JSON.parse((await send(server.url, "/api/collection")).text);
  const [shown] = (await collection()).prototypes;
  assert.equal(shown.open, process.platform === "darwin" ? "yes" : "not-mac");
  assert.deepEqual((await collection()).opening, {}, "nothing is left behind by a failure");

  const { iphone } = await import("../skills/design-prototype/scripts/runners/swiftui/index.mjs");
  const real = iphone.open;
  t.after(() => void (iphone.open = real));
  /** @type {(value?: unknown) => void} */
  let finish = () => {};
  iphone.open = async (_ws, info, say) => {
    say?.("create");
    await new Promise((resolve) => (finish = resolve));
    return { built: info.id !== "demo" };
  };
  const answer = open();
  for (let i = 0; i < 100 && !(await collection()).opening.demo; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  const { step, since } = (await collection()).opening.demo;
  assert.deepEqual([step, Date.now() - Date.parse(since) < 10_000], ["create", true]);
  finish();
  assert.deepEqual([(await answer).status, (await collection()).opening], [200, {}]);
  assert.equal(readHistory(ws, "demo").length, 0);
});

test("a prototype that runs on the page has no app to open", async (t) => {
  const { server, open } = await start(t);
  assert.equal((await open()).status, 404);
  assert.equal(JSON.parse((await send(server.url, "/api/collection")).text).prototypes[0].open, null);
});

test("unknown hosts are rejected, which stops DNS rebinding", async (t) => {
  const { server } = await start(t);
  for (const url of [server.url, server.previewUrl]) assert.equal((await send(url, "/", { headers: { host: "evil.example" } })).status, 403);
  assert.equal((await send(server.url, "/", { headers: { host: `localhost:${server.port}` } })).status, 200);
  assert.equal((await send(server.url, "/api/collection")).headers["access-control-allow-origin"], undefined);
});

test("paths outside the prototype folder are rejected", async (t) => {
  const { ws, server, review } = await start(t);
  fs.writeFileSync(path.join(ws.project, "secret.txt"), "secret");
  fs.symlinkSync(path.join(ws.project, "secret.txt"), path.join(ws.dir, "demo", "screens", "link.png"));
  for (const target of ["/../../secret.txt", "/%2e%2e/%2e%2e/secret.txt", "/screens/demo/..%2f..%2f..%2fsecret.txt", "/screens/demo/../../prototype.json", "/screens/demo/link.png", "/screens/..%2fdemo/x.png", "/screens/demo/%00.png", "/screens/demo/%E0%A4%A"]) {
    const { status, text } = await send(server.url, target);
    assert.ok(status >= 400 && status < 500, `${target} gave ${status}`);
    assert.doesNotMatch(text, /^secret/);
  }
  assert.equal((await send(server.previewUrl, "/..%2f..%2fsecret.txt/x")).status, 404);
  assert.equal((await review({}, {}, "..%2fdemo")).status, 404);
  assert.equal((await send(server.url, "/screens/demo/desktop/home.png")).status, 200);
});

test("a reviews folder that links elsewhere is not written to", async (t) => {
  const { ws, review } = await start(t);
  const elsewhere = path.join(ws.project, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(ws.dir, "reviews"));
  assert.equal((await review()).status, 403);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("bad and outdated reviews are refused", async (t) => {
  const { ws, review } = await start(t);
  assert.equal((await review({ verdict: "maybe" })).status, 400);
  assert.equal((await review({ comments: [] })).status, 400);
  assert.equal((await review({ comments: [{ page: "nope", text: "x" }] })).status, 400);
  assert.equal((await review({ comments: [{ page: null, text: "x".repeat(300_000) }] })).status, 413);
  const seen = revisionOf(ws, "demo");
  edit(ws, "export default { newer: true };\n");
  assert.equal((await review({ revision: seen })).status, 409);
  assert.deepEqual(readHistory(ws, "demo"), []);
});

test("a question is stored with its page, and shown with its answer", async (t) => {
  const { ws, server, ask } = await start(t);
  const html = "<img src=x onerror=alert(1)>";
  const response = await ask({ text: html });
  assert.equal(response.status, 201);
  const [shown] = JSON.parse(response.text).prototypes;
  assert.deepEqual([shown.status, shown.questions[0].open, shown.questions[0].told, shown.questions[0].messages[0].text], ["pending", true, false, html]);
  assert.equal(JSON.parse(response.text).listening, false);
  assert.equal((await ask({ thread: "q1", text: "And then?" })).status, 201);
  addAnswer(ws, "demo", "q2", { text: "Then you save", suggest: "Say so on the button" });
  const [after] = JSON.parse((await send(server.url, "/api/collection")).text).prototypes;
  assert.equal(after.questions[0].open, false);
  assert.equal(after.questions[0].messages[2].suggestion, "Say so on the button");
});

test("questions are as protected as reviews, and the page cannot write answers", async (t) => {
  const { ws, server, origin, ask } = await start(t);
  for (const wrong of ["https://evil.example", "null", server.previewUrl.slice(0, -1)]) assert.equal((await ask({}, { origin: wrong })).status, 403, wrong);
  for (const token of ["", "0".repeat(64)]) assert.equal((await ask({}, { "x-prototype-token": token })).status, 403);
  assert.equal((await ask({}, { "content-type": "text/plain" })).status, 415);
  for (const id of ["other", "..%2Fdemo", "systems"]) assert.equal((await ask({}, {}, id)).status, 404, id);
  assert.equal((await send(server.url, "/api/prototypes/demo/answers", { method: "POST", headers: { origin } }, {})).status, 405);
  for (const bad of [{ text: "" }, { text: 5 }, { text: "x".repeat(5001) }, { page: "nope" }, { state: "nope" }, { set: "../demo" }, { revision: "old" }, { thread: "q1" }, { thread: { id: "q1" } }]) assert.equal((await ask(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await ask({ text: "x".repeat(300_000) })).status, 413);
  const before = revisionOf(ws, "demo");
  edit(ws, "export default { newer: true };\n");
  assert.equal((await ask({ page: "gone", revision: before })).status, 409);
  assert.deepEqual(readHistory(ws, "demo"), []);
  const elsewhere = path.join(ws.project, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(ws.dir, "reviews"));
  assert.equal((await ask()).status, 403);
});

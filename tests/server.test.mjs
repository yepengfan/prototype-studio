import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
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

async function start(/** @type {import("node:test").TestContext} */ t) {
  const ws = makeWorkspace(t);
  markChecked(ws, "demo");
  const screens = path.join(ws.dir, "demo", "screens", "desktop");
  fs.mkdirSync(screens, { recursive: true });
  fs.writeFileSync(path.join(screens, "home.png"), "png");
  const server = await startCollection(ws);
  t.after(() => server.close());
  const origin = server.url.slice(0, -1);
  const review = (/** @type {Record<string, unknown>} */ body = {}, /** @type {Record<string, string>} */ headers = {}, id = "demo") =>
    send(server.url, `/api/prototypes/${id}/reviews`, { method: "POST", headers: { origin, "content-type": "application/json", ...headers } }, { verdict: "changes", revision: revisionOf(ws, "demo"), comments: [{ page: "home", text: "Fix it" }], ...body });
  return { ws, server, origin, review };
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

import { promises as fs } from "node:fs";
import http from "node:http";
import type { Server, ServerResponse } from "node:http";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { config, paths } from "../server/config.js";
import { StudioError } from "../server/errors.js";
import { fetchDocument } from "../server/sources/fetcher.js";
import { createProject, loadProject, updateProject } from "../server/store.js";
import { importDesignSystem } from "../server/studio.js";

const previousDataDir = config.dataDir;
const previousTimeoutMs = config.networkTimeoutMs;

let tempDataDir: string;
let server: Server;
let origin: string;
const openResponses = new Set<ServerResponse>();

beforeEach(async () => {
  tempDataDir = await fs.mkdtemp(path.resolve(".studio-fetcher-test-"));
  config.dataDir = tempDataDir;
  config.networkTimeoutMs = 150;

  server = http.createServer((req, res) => {
    if (req.url === "/stall-body.json" || req.url === "/index.json") {
      openResponses.add(res);
      res.on("close", () => openResponses.delete(res));
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"name":"stalled"');
      return;
    }
    if (req.url === "/stall-error.json") {
      openResponses.add(res);
      res.on("close", () => openResponses.delete(res));
      res.writeHead(404, { "content-type": "text/plain" });
      res.write("missing");
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
});

afterEach(async () => {
  for (const res of openResponses) res.destroy();
  openResponses.clear();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fs.rm(tempDataDir, { recursive: true, force: true });
  config.dataDir = previousDataDir;
  config.networkTimeoutMs = previousTimeoutMs;
});

describe("fetchDocument timeout bounds", () => {
  it("aborts when a registry sends headers promptly but stalls streaming the body", async () => {
    const started = Date.now();
    await expect(fetchDocument(`${origin}/stall-body.json`)).rejects.toMatchObject({
      name: StudioError.name,
      status: 502,
    });
    expect(Date.now() - started).toBeLessThan(1500);
    await expect(fs.readdir(paths.registryCache())).rejects.toMatchObject({ code: "ENOENT" });
  }, 2500);

  it("rejects non-OK responses with their HTTP status without stalling on the error body", async () => {
    await expect(fetchDocument(`${origin}/stall-error.json`)).rejects.toMatchObject({
      name: StudioError.name,
      status: 404,
    });
  }, 2500);

  it("releases project mutations after a stalled registry body times out", async () => {
    const project = await createProject("Stalled import");
    await expect(
      importDesignSystem(project.id, "Stalled UI", {
        kind: "registry",
        url: origin,
      }),
    ).rejects.toMatchObject({
      name: StudioError.name,
      status: 502,
    });

    await updateProject(project.id, (current) => ({ ...current, name: "Recovered" }));
    expect((await loadProject(project.id)).name).toBe("Recovered");
  }, 2500);
});

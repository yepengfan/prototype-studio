// The collection server. Two loopback origins: one for the collection and its
// review API, one for the prototypes. Prototype code therefore runs in another
// origin and cannot read the collection or submit a review.
import { randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { runnerFor } from "../runners/index.mjs";
import { addedOf, hashOf, placeOf, readAdded, readSeen } from "./components.mjs";
import { addQuestion, threadsOf } from "./questions.mjs";
import { addReview, readHistory, statusOf } from "./reviews.mjs";
import { isListening, isTold, readTold, requestsOf } from "./waiting.mjs";
import { TEMPLATE_DIR, UserError, isInside, listPrototypeIds, listSystems, prototypeDir, readPrototype, revisionOf } from "./workspace.mjs";

/** @typedef {import("./workspace.mjs").Workspace} Workspace */

const HOST = "127.0.0.1";
const MAX_BODY = 256 * 1024;
/** @type {Record<string, string>} */
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".avif": "image/avif",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

class HttpError extends Error {
  constructor(/** @type {number} */ status, /** @type {string} */ message) {
    super(message);
    this.status = status;
  }
}

/** Resolve a URL path inside `root`. Rejects traversal and symlinks that leave it. */
export function resolveInside(/** @type {string} */ root, /** @type {string} */ urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    throw new HttpError(400, "Bad path");
  }
  const file = path.resolve(root, `./${decoded}`);
  if (decoded.includes("\0") || !isInside(path.resolve(root), file)) throw new HttpError(403, "Outside the served folder");
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, "Not found");
  if (!isInside(fs.realpathSync(root), fs.realpathSync(file))) throw new HttpError(403, "Outside the served folder");
  return file;
}

function sendFile(/** @type {http.ServerResponse} */ response, /** @type {string} */ file) {
  const body = fs.readFileSync(file);
  response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  response.end(body);
}

function sendJson(/** @type {http.ServerResponse} */ response, /** @type {number} */ status, /** @type {unknown} */ value) {
  response.writeHead(status, { "Content-Type": TYPES[".json"] });
  response.end(JSON.stringify(value));
}

/**
 * A loopback-only server. The Host check stops DNS rebinding, where a website
 * points its own name at 127.0.0.1.
 * @param {(request: http.IncomingMessage, response: http.ServerResponse, url: URL) => unknown} handle
 */
async function listen(handle, port = 0) {
  const server = http.createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");
    try {
      const own = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
      if (![`${HOST}:${own}`, `localhost:${own}`].includes(request.headers.host ?? "")) throw new HttpError(403, "Unknown host");
      await handle(request, response, new URL(request.url ?? "/", `http://${request.headers.host}`));
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof UserError ? 400 : 500;
      if (status === 500) console.error(error);
      if (response.headersSent) response.destroy();
      else sendJson(response, status, { error: /** @type {Error} */ (error).message });
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => resolve(undefined));
  });
  const actual = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  return {
    port: actual,
    url: `http://${HOST}:${actual}/`,
    close: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}

function readOnly(/** @type {http.IncomingMessage} */ request) {
  if (request.method !== "GET" && request.method !== "HEAD") throw new HttpError(405, "Read only");
}

/** Serve one folder, used for walkthroughs. */
export const serveFiles = (/** @type {string} */ dir) =>
  listen((request, response, url) => {
    readOnly(request);
    sendFile(response, resolveInside(dir, url.pathname));
  });

/** What the collection page shows, derived from the info and review files on every request. */
export function readCollection(/** @type {Workspace} */ ws) {
  const systems = new Map(listSystems(ws).map((system) => [system.id, system.name]));
  /** @type {any[]} */
  const prototypes = [];
  /** @type {{ id: string, error: string }[]} */
  const broken = [];
  const told = readTold(ws);
  const added = readAdded(ws);
  for (const id of listPrototypeIds(ws)) {
    try {
      const info = readPrototype(ws, id);
      if (!info.checked) continue; // Still being made; it joins after its first full check.
      const revision = revisionOf(ws, id);
      const history = readHistory(ws, id);
      const dir = path.join(prototypeDir(ws, id), "screens");
      const runner = runnerFor(info.platform);
      /** @type {Record<string, string[]>} */
      const screens = {};
      let picture = "png";
      for (const size of fs.existsSync(dir) ? fs.readdirSync(dir) : [])
        if (fs.statSync(path.join(dir, size)).isDirectory()) {
          const files = fs.readdirSync(path.join(dir, size)).filter((f) => /\.(png|avif)$/.test(f));
          if (files.some((f) => f.endsWith(".avif"))) picture = "avif";
          screens[size] = files.map((f) => f.slice(0, f.lastIndexOf(".")));
        }
      prototypes.push({
        id,
        name: info.name,
        description: info.description ?? "",
        platform: info.platform,
        system: systems.get(info.system) ?? info.system,
        pages: info.pages,
        flow: info.flow,
        components: describeNew(ws, info, added),
        missing: info.missing,
        updatedAt: info.checked.at,
        checked: info.checked.revision === revision,
        revision,
        status: statusOf(history, revision),
        history,
        questions: threadsOf(history).map((thread) => ({ ...thread, told: isTold(told, id, thread.last) })),
        /** Whether an agent has been handed the last review. */
        told: requestsOf(history).some((request) => "verdict" in request.entry && isTold(told, id, request.key)),
        /** The version in front of the user: pictures stay those of the last check while the files change. */
        shown: runner.preview ? revision : info.checked.revision,
        screens,
        /** File type of the screens. */
        picture,
        // Without a live preview, the walk's recording is what the user reviews.
        live: Boolean(runner.preview),
        /** Whether the user can start it as a real app: "yes", or the reason why this machine cannot. */
        open: runner.open ? (runner.cannotOpen?.() ?? "yes") : null,
        walk: readWalk(dir),
      });
    } catch (error) {
      broken.push({ id, error: /** @type {Error} */ (error).message });
    }
  }
  // The same files under the same name are one component, wherever they are.
  for (const p of prototypes)
    for (const c of p.components) c.alsoIn = prototypes.filter((o) => o !== p && o.components.some((/** @type {any} */ x) => x.name === c.name && x.hash === c.hash)).map((o) => ({ id: o.id, name: o.name }));
  prototypes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { project: path.basename(ws.project), prototypes, broken, listening: isListening(ws) };
}

/** The new components of a prototype, where its pictures show them, and whether the project has them by now. */
function describeNew(/** @type {Workspace} */ ws, /** @type {import("./workspace.mjs").Prototype} */ info, /** @type {import("./components.mjs").Added[]} */ added) {
  if (!info.components?.length) return [];
  const seen = readSeen(ws, info.id);
  return info.components.map((c) => {
    const hash = hashOf(ws, info, c.name);
    const entry = addedOf(added, c.name, hash);
    return { ...c, hash, seenOn: seen[c.name] ?? [], added: entry ? { as: entry.as, parameters: entry.parameters, ...placeOf(ws, entry) } : null };
  });
}

/** Clickable screenshots, if this prototype has them. */
function readWalk(/** @type {string} */ screens) {
  const file = path.join(screens, "walk.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).sets : null;
}

async function readBody(/** @type {http.IncomingMessage} */ request) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Expected JSON");
  }
}

export async function startCollection(/** @type {Workspace} */ ws, port = 0) {
  const preview = await listen(async (request, response, url) => {
    readOnly(request);
    const [, id, ...rest] = url.pathname.split("/");
    if (!listPrototypeIds(ws).includes(id)) throw new HttpError(404, "Not found");
    const info = readPrototype(ws, id);
    const { preview: build } = runnerFor(info.platform);
    if (!build) throw new HttpError(404, "This platform is reviewed through screenshots");
    const name = rest.join("/") || "index.html";
    response.setHeader("Content-Security-Policy", `frame-ancestors http://${HOST}:${collection.port} http://localhost:${collection.port}`);
    let dir = path.join(ws.cache, id, "dist");
    if (name === "index.html") {
      try {
        dir = await build(ws, info);
      } catch (error) {
        console.error(error);
        response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        return void response.end(/** @type {Error} */ (error).message);
      }
    }
    sendFile(response, resolveInside(dir, name));
  });

  // The page gets it with the collection, which no other origin can read, and sends it with every write.
  const token = randomBytes(32).toString("hex");
  /** Only the collection page itself may write: not another website, not a form, not a prototype. */
  const fromThePage = (/** @type {http.IncomingMessage} */ request) => {
    // Browsers always send Origin on a cross-origin write, and a page cannot fake it.
    if (request.headers.origin !== `http://${request.headers.host}`) throw new HttpError(403, "Cross-origin write rejected");
    const sent = Buffer.from(String(request.headers["x-prototype-token"] ?? ""));
    if (sent.length !== token.length || !timingSafeEqual(sent, Buffer.from(token))) throw new HttpError(403, "Missing or old token");
    if (!/^application\/json\b/.test(request.headers["content-type"] ?? "")) throw new HttpError(415, "Expected JSON");
  };

  /** Prototypes that are being opened, and what takes so long. For every page that shows them. @type {Map<string, { step: string, since: string }>} */
  const opening = new Map();
  const startApp = async (/** @type {import("./workspace.mjs").Prototype} */ info, /** @type {NonNullable<import("../runners/index.mjs").Runner["open"]>} */ open) => {
    const first = !opening.has(info.id);
    const say = (/** @type {string} */ step) => void (first && opening.set(info.id, { step, since: new Date().toISOString() }));
    say("");
    try {
      return await open(ws, info, say);
    } finally {
      if (first) opening.delete(info.id);
    }
  };

  const assets = path.join(TEMPLATE_DIR, "collection");
  /** @type {Awaited<ReturnType<typeof listen>>} */
  let collection;
  const handle = async (/** @type {http.IncomingMessage} */ request, /** @type {http.ServerResponse} */ response, /** @type {URL} */ url) => {
    response.setHeader("Content-Security-Policy", `default-src 'self'; frame-src http://${HOST}:${preview.port}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
    const write = url.pathname.match(/^\/api\/prototypes\/([^/]+)\/(reviews|questions)$/);
    if (request.method === "POST" && write) {
      fromThePage(request);
      if (!listPrototypeIds(ws).includes(write[1])) throw new HttpError(404, "Not found");
      const reviews = path.join(ws.dir, "reviews");
      if (fs.existsSync(reviews) && !isInside(fs.realpathSync(ws.dir), fs.realpathSync(reviews))) throw new HttpError(403, "Outside the prototype folder");
      const body = await readBody(request);
      try {
        (write[2] === "reviews" ? addReview : addQuestion)(ws, write[1], body);
      } catch (error) {
        if (error instanceof UserError && error.message === "STALE") throw new HttpError(409, "The prototype changed since it was opened");
        throw error;
      }
      return sendJson(response, 201, readCollection(ws));
    }
    const app = url.pathname.match(/^\/api\/prototypes\/([^/]+)\/open$/);
    if (request.method === "POST" && app) {
      fromThePage(request);
      // The id picks one of the known prototypes. Nothing else from the request reaches the app.
      if (!listPrototypeIds(ws).includes(app[1])) throw new HttpError(404, "Not found");
      const info = readPrototype(ws, app[1]);
      const { open } = runnerFor(info.platform);
      if (!open) throw new HttpError(404, "This platform has no app to open");
      const { revision } = (await readBody(request)) ?? {};
      if (revision !== revisionOf(ws, info.id)) throw new HttpError(409, "The prototype changed since it was opened");
      try {
        return sendJson(response, 200, await startApp(info, open));
      } catch (error) {
        const { code, message } = /** @type {UserError & { code?: string }} */ (error);
        if (!(error instanceof UserError)) throw error;
        console.error(message);
        return sendJson(response, 409, { code: code ?? "failed", error: message });
      }
    }
    readOnly(request);
    if (url.pathname === "/api/collection") return sendJson(response, 200, { ...readCollection(ws), opening: Object.fromEntries(opening), previewUrl: preview.url, token });
    const screen = url.pathname.match(/^\/screens\/([^/]+)\/(.+)$/);
    if (screen) {
      if (!listPrototypeIds(ws).includes(screen[1])) throw new HttpError(404, "Not found");
      return sendFile(response, resolveInside(path.join(prototypeDir(ws, screen[1]), "screens"), screen[2]));
    }
    sendFile(response, resolveInside(assets, url.pathname === "/" ? "index.html" : url.pathname));
  };
  try {
    collection = await listen(handle, port);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EADDRINUSE") throw error;
    collection = await listen(handle);
  }
  return {
    url: collection.url,
    port: collection.port,
    previewUrl: preview.url,
    close: async () => void (await Promise.all([collection.close(), preview.close()])),
  };
}

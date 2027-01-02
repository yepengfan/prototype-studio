import { createClicks, setName } from "./clicks.js";
import { fill, h, option, screenUrl, sync } from "./dom.js";
import { createQuestions, questionMarks } from "./questions.js";
import { createReview } from "./review.js";
import { locale, t } from "./strings.js";
import { createComponentPanel, howLine, newMark } from "./components.js";
import { pageTitle, viewsOf } from "./target.js";

document.documentElement.lang = locale;
const app = document.getElementById("app");
const SIZES = {
  web: [["desktop", 1280, 800], ["tablet", 768, 1024], ["phone", 390, 844]],
  mobile: [["phone", 390, 844], ["phone-small", 360, 640], ["phone-large", 430, 932]],
};

const time = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
/** Shown when the server is gone. The page stays, with everything the user typed. */
const offline = h("p", { className: "alert offline", role: "alert", hidden: true }, t.offline);
document.body.prepend(offline);
const badge = (status) => h("span", { className: `badge ${status}` }, t.status[status]);

/** Only this page knows the token, so no other website can approve a prototype or open an app. */
const post = async (path, body) => {
  const send = () => fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Prototype-Token": data.token }, body: JSON.stringify(body) });
  const response = await send();
  if (response.status !== 403) return response;
  // The server was started again since this page was loaded.
  data = { ...data, token: (await (await fetch("/api/collection")).json()).token };
  return send();
};

let data;
let filter = "all";
/** The open detail view; kept alive so a refresh never reloads the prototype. */
let detail = null;

/** The last answer of the server, to do nothing when nothing has changed. */
let loaded = "";
/** Counts writes, so a slower, older answer cannot undo what one just showed. */
let writes = 0;

async function load() {
  try {
    if (!(await refresh())) throw new Error("No collection");
  } catch {
    if (!data) fill(app, h("div", { className: "notice" }, h("p", {}, t.loadFailed), h("button", { className: "button", onclick: load }, t.retry)));
  }
}

/** Pick up what the agent did. Safe at any moment, also while the user types. */
async function refresh() {
  const before = writes;
  let text;
  try {
    const response = await fetch("/api/collection");
    if (!response.ok) throw new Error(String(response.status));
    text = await response.text();
  } catch {
    offline.hidden = !data;
    return false;
  }
  offline.hidden = true;
  if (before !== writes) return true;
  if (text === loaded) detail?.tick();
  else {
    loaded = text;
    data = JSON.parse(text);
    render();
  }
  return true;
}

/** What the review form and the questions need of this page. */
const api = {
  project: () => data.project,
  listening: () => data.listening && offline.hidden,
  time,
  post,
  refresh,
  /** The collection as the server returned it after a write. */
  accept(next) {
    writes++;
    loaded = "";
    data = { ...data, ...next };
    render();
  },
};

function render() {
  const id = location.hash.match(/^#\/p\/([a-z0-9-]+)$/)?.[1];
  const prototype = id && data.prototypes.find((p) => p.id === id);
  if (prototype && detail?.id === id) return detail.update(prototype);
  // The agent is in the middle of a change. Keep the page, and what the user is typing.
  if (id && detail?.id === id && data.broken.some((b) => b.id === id)) return detail.update(null);
  const arrived = detail || !app.querySelector(".top");
  detail = null;
  if (!id) {
    if (arrived) show();
    return renderList();
  }
  if (!prototype) return show(h("div", { className: "notice" }, h("p", {}, t.notFound), h("a", { href: "#/" }, t.back)));
  detail = createDetail(prototype);
  show(detail.root);
  detail.layout();
}

/** Another view, from its top. */
function show(...view) {
  app.replaceChildren(...view);
  window.scrollTo(0, 0);
}

// ---- List ----

function renderList() {
  document.title = `${t.title} - ${data.project}`;
  const counts = Object.fromEntries(Object.keys(t.status).map((s) => [s, data.prototypes.filter((p) => p.status === s).length]));
  const chip = (value, label, count) =>
    h("button", { className: "chip", "aria-pressed": String(filter === value), onclick: () => ((filter = value), renderList()) }, label, h("span", { className: "count" }, String(count)));
  const shown = data.prototypes.filter((p) => filter === "all" || p.status === filter);
  fill(app,
    h("header", { className: "top" }, h("div", {}, h("h1", {}, t.title), h("p", { className: "project" }, data.project)),
      h("div", { className: "chips", role: "group", "aria-label": t.review }, chip("all", t.all, data.prototypes.length), Object.entries(t.status).map(([s, label]) => chip(s, label, counts[s])))),
    data.broken.length > 0 && h("div", { className: "alert", role: "alert" }, t.broken, h("ul", {}, data.broken.map((b) => h("li", {}, `${b.id}: ${b.error}`)))),
    shown.length ? h("div", { className: "grid" }, shown.map(card))
      : h("div", { className: "notice" }, h("p", {}, data.prototypes.length ? t.emptyFilter : t.empty), !data.prototypes.length && h("p", { className: "muted" }, t.emptyHint)),
  );
}

function card(p) {
  const size = p.walk ? Object.keys(p.walk)[0] : p.platform === "mobile" ? "phone" : "desktop";
  const cover = p.screens[size]?.find((name) => name === p.pages[0].id) ?? p.screens[size]?.[0];
  return h("a", { className: "card", href: `#/p/${p.id}` },
    h("div", { className: `cover ${{ web: "web", "swiftui-mac": "window" }[p.platform] ?? "mobile"}` }, cover ? h("img", { src: screenUrl(p, size, cover), alt: t.screenshotAlt(p.name, t.sizes[size] ?? setName(p, size)) }) : h("span", { className: "muted" }, t.noScreenshot)),
    h("div", { className: "card-body" }, h("div", { className: "card-title" }, h("h2", {}, p.name), badge(p.status)), questionMarks(data.project, p), facts(p)));
}

const facts = (p) =>
  h("dl", { className: "facts" }, [
    [t.platformLabel, t.platform[p.platform] ?? p.platform],
    [t.system, p.system],
    p.components.length > 0 && [t.newComponents, p.components.map((c) => c.title).join(", ")],
    [t.missing, p.missing.map((m) => m.name).join(", ") || t.none],
    [t.updated, time(p.updatedAt)],
  ].filter(Boolean).map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value))));

// ---- Detail ----

function createDetail(initial) {
  let p = initial;
  /** What is on show. While the agent changes the files, that stays the last version that passed. */
  let shown = initial;
  let page = p.pages[0].id;
  /** "" is the page as it opens; null is a moment between two named screens. */
  let state = "";
  document.title = `${p.name} - ${t.title}`;

  const stateBar = h("div", { className: "states", role: "group", "aria-label": t.states });
  const pageBar = h("div", { className: "tabs", role: "group", "aria-label": t.pages });
  const heading = h("div", { className: "detail-title" });
  const about = h("div", {});
  const howTo = createHowTo();
  const component = createComponentPanel((id) => open(id));
  const drawPanels = () => {
    review.draw();
    questions.draw();
  };
  const moved = (nextPage, nextState) => {
    [page, state] = [nextPage, nextState];
    draw();
    drawPanels();
  };
  const viewer = p.live ? createLive(() => shown, () => ({ page, state }), moved) : createRecorded(() => shown, moved);
  const opener = createOpener(() => shown, () => data.opening?.[p.id]);
  const look = () => viewer.look?.();
  const review = createReview(api, () => p, () => ({ page, state }), look);
  const questions = createQuestions(api, () => p, () => ({ page, state, version: shown.shown }), look, review.write);

  function open(nextPage, nextState = "") {
    [page, state] = [nextPage, nextState];
    viewer.open(page, state);
    draw();
    drawPanels();
  }

  /** Also when only the news is new: where a component is changes without another version of the prototype. */
  function drawNews() {
    fill(pageBar, ...viewsOf(shown).map((x) => option([x.component && newMark(x.component), x.title], x.id === page, () => open(x.id))));
    component.draw(shown, page, state);
  }

  function draw() {
    drawNews();
    const states = shown.pages.find((x) => x.id === page)?.states ?? [];
    stateBar.hidden = states.length === 0;
    fill(stateBar, h("span", { className: "muted" }, t.states), ...[{ id: "", title: t.defaultState }, ...states].map((s) => option([s.title, viewer.lightOnly?.(page, s.id) && h("span", { className: "only" }, t.lightOnly)], s.id === state, () => open(page, s.id))));
    howTo.draw(shown, page, state);
    viewer.draw();
    layout();
  }

  /** Show the chosen size in full, scaled down when the window is smaller. */
  function layout() {
    const room = viewer.stage.clientWidth;
    if (room) viewer.layout(room, window.innerHeight - 220 - howTo.root.offsetHeight - component.root.offsetHeight);
  }

  function info() {
    sync(heading, [p.name, p.status], () => [h("h1", {}, p.name), badge(p.status)]);
    sync(about, [p.name, p.description, p.components, p.missing, p.flow, p.pages, p.updatedAt, p.system], () => [
      facts(p),
      p.description && h("p", { className: "description" }, p.description),
      p.missing.length > 0 && h("section", {}, h("h3", {}, t.missing), h("ul", { className: "plain" }, p.missing.map((m) => h("li", {}, h("strong", {}, m.name), h("span", {}, m.note))))),
      p.flow.length > 0 && h("section", {}, h("h3", {}, t.flow), h("ol", { className: "plain" }, p.flow.map((f) => h("li", {}, h("strong", {}, `${pageTitle(p, f.from)} → ${pageTitle(p, f.to)}`), h("span", {}, f.action))))),
    ]);
  }

  const root = h("div", { className: "detail" },
    h("header", { className: "detail-head" }, h("a", { className: "back", href: "#/" }, `← ${t.back}`), heading),
    h("div", { className: "columns" },
      h("section", { className: "viewer" }, pageBar, h("div", { className: "controls" }, viewer.controls, p.open && opener.button), opener.message, stateBar, howTo.root, component.root, viewer.stage, viewer.next, p.open && h("p", { className: "muted recorded" }, p.platform === "swiftui" ? t.recordedPhone : t.recordedWindow)),
      h("aside", { className: "side" }, review.root, questions.root, review.history, h("section", { className: "box" }, h("h2", {}, t.about), about))));
  info();
  if (p.walk) viewer.open(page, state);
  draw();

  return {
    id: p.id,
    root,
    layout,
    /** Nothing new, but time has passed. */
    tick() {
      questions.draw();
      opener.draw();
    },
    /** @param next  Null while its files cannot be read. */
    update(next) {
      p = next ?? { ...p, checked: false };
      info();
      if (p.checked) {
        const changed = p.revision !== shown.revision || !shown.checked;
        shown = p;
        if (changed) {
          const now = viewsOf(p).find((x) => x.id === page);
          if (!now) [page, state] = [p.pages[0].id, ""];
          else if (state && !now.states?.some((x) => x.id === state)) state = "";
          viewer.update(page, state);
          draw();
          review.updated();
        } else drawNews();
      }
      drawPanels();
      opener.draw();
    },
  };
}

/** What can be done on the page or state on show, next to the picture. */
function createHowTo() {
  const root = h("section", { className: "howto", "aria-label": t.howTo });
  return {
    root,
    draw(p, page, state) {
      const parts = p.pages.flatMap((x) => [{ at: x.id, howTo: x.howTo }, ...(x.states ?? []).map((s) => ({ at: `${x.id}/${s.id}`, howTo: s.howTo }))]).filter((part) => part.howTo);
      root.hidden = !parts.length;
      // All of them lie in one place, so its height, and with it the picture, never moves.
      sync(root, parts, () => parts.map((part) => h("div", { "data-at": part.at }, h("h3", {}, t.howTo), h("ul", {}, part.howTo.map((how) => howLine(p, how))))));
      root.hidden ||= page.startsWith("+");
      const at = parts.some((part) => part.at === `${page}/${state}`) ? `${page}/${state}` : page;
      for (const box of root.children) box.classList.toggle("on", box.dataset.at === at);
    },
  };
}

/** Longer than any step should take. */
const SLOW = 150_000;

/**
 * Starts the prototype as a real app on this computer, where every control works.
 * @param progress  What the server says while it is being opened, by this page or another one.
 */
function createOpener(current, progress) {
  const button = h("button", { className: "button open", onclick: open }, t.openApp);
  const message = h("p", { className: "message opened", role: "status" });
  const phone = current().platform === "swiftui";
  /** This page has asked and has no answer yet. */
  let asked = false;
  /** The text on show is about something that has not ended. */
  let busy = false;
  const say = (text, bad = false) => {
    busy = false;
    sync(message, text, () => text);
    message.classList.toggle("bad", bad);
    message.classList.remove("working");
  };
  if (current().open !== "yes") {
    button.disabled = true;
    say(t.openFailed[current().open] ?? "", true);
  }

  function draw() {
    if (current().open !== "yes") return;
    const now = progress();
    button.disabled = asked || Boolean(now);
    if (!button.disabled) return void (busy && say(""));
    const slow = now && Date.now() - Date.parse(now.since) > SLOW;
    say(phone ? `${t.openingPhone[now?.step] ?? t.openingPhone.launch}${slow ? ` ${t.openingSlow}` : ""}` : t.opening);
    message.classList.add("working");
    busy = true;
  }

  async function open() {
    const { id, revision } = current();
    asked = true;
    draw();
    const [text, bad] = await ask(id, revision);
    asked = false;
    // What was known of the progress is over, too.
    await refresh();
    button.disabled = false;
    say(text, bad);
  }

  async function ask(id, revision) {
    try {
      const response = await post(`/api/prototypes/${id}/open`, { revision });
      if (response.ok) return [phone ? t.openedPhone : t.opened];
      const { code } = await response.json();
      if (response.status === 409 && !code) return [t.stale, true];
      return [t.openFailed[code] ?? (phone ? t.openFailed.failedPhone : t.openFailed.failed), true];
    } catch {
      return [phone ? t.openFailed.failedPhone : t.openFailed.failed, true];
    }
  }
  draw();
  return { button, message, draw };
}

/** A running prototype in a frame, next to its screenshots. */
function createLive(current, where, moved) {
  let mode = "live";
  /** The samples of a component are as tall as they need to be, and say so themselves. By size, as that decides how lines break. */
  const tallness = new Map();
  /** A sample that fills the window would grow with it, without an end. */
  let changes = 0;
  const sampleHeight = () => tallness.get(`${where().page} ${size[0]}`);
  // A desktop page shrunk onto a phone is unreadable, so start with the phone size there.
  let size = SIZES[current().platform].find(([name]) => window.innerWidth > 600 || name === "phone");
  const origin = new URL(data.previewUrl).origin;

  const address = () => {
    const p = current();
    const { page, state } = where();
    const item = viewsOf(p).find((x) => x.id === page);
    const query = new URLSearchParams({ ...item?.params, ...(state ? { state } : {}) }).toString();
    return `${data.previewUrl}${p.id}/index.html?v=${p.revision}#/${page}${query ? `?${query}` : ""}`;
  };

  const frame = h("iframe", { title: current().name, src: address() });
  const shot = h("img", {});
  const noShot = h("p", { className: "muted" }, t.noScreenAtSize);
  const device = h("div", { className: "device" }, frame, shot, noShot);
  const alone = h("a", { className: "alone", target: "_blank", rel: "noreferrer" }, t.openAlone);
  const modeBar = h("div", { className: "segmented", role: "group", "aria-label": t.mode });
  const sizeBar = h("div", { className: "segmented", role: "group", "aria-label": t.size });
  const redraw = () => {
    draw();
    detail.layout();
  };

  function draw() {
    const p = current();
    const { page, state } = where();
    fill(modeBar, ...["live", "screenshots"].map((m) => option(t[m], m === mode, () => ((mode = m), redraw()))));
    fill(sizeBar, ...SIZES[p.platform].map((s) => option(t.sizes[s[0]], s === size, () => ((size = s), redraw()))));
    alone.href = address();
    alone.hidden = mode !== "live";

    const name = state ? `${page}--${state}` : page;
    const has = p.screens[size[0]]?.includes(name);
    if (mode === "screenshots" && has) {
      shot.src = screenUrl(p, size[0], name);
      shot.alt = t.screenshotAlt(pageTitle(p, page), t.sizes[size[0]]);
    }
    // Hide the frame instead of removing it: removing would reload the prototype.
    frame.hidden = mode !== "live";
    shot.hidden = mode === "live" || !has;
    noShot.hidden = mode === "live" || has;
  }

  window.addEventListener("message", (event) => {
    const p = current();
    if (detail?.id !== p.id || event.origin !== origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === "prototype:height" && event.data.page === where().page && event.data.height > 0) {
      const key = `${where().page} ${size[0]}`;
      const height = Math.min(Number(event.data.height), 20_000);
      if (tallness.get(key) === height || event.data.width !== size[1] || ++changes > 50) return;
      tallness.set(key, height);
      return detail.layout();
    }
    if (event.data?.type !== "prototype:page") return;
    if (event.data.page === where().page || !viewsOf(p).some((x) => x.id === event.data.page)) return;
    moved(event.data.page, "");
  });

  return {
    stage: h("div", { className: "stage" }, device),
    controls: [modeBar, sizeBar, alone],
    draw,
    open: () => void (frame.src = address()), // Only the hash changes, so the mock data survives.
    update: () => void (frame.src = address()),
    layout(room, tall) {
      const samples = where().page.startsWith("+");
      const [, width, screen] = size;
      const height = (samples && sampleHeight()) || screen;
      // Of samples, the page scrolls to the rest, so they keep a size that can be read.
      const scale = Math.min(1, room / width, samples ? 1 : Math.max(480, tall) / height);
      device.classList.toggle("samples", samples);
      device.style.width = `${width * scale}px`;
      device.classList.toggle("scrolls", mode === "screenshots");
      device.style.height = samples && mode === "screenshots" ? "auto" : `${height * scale}px`;
      frame.style.cssText = `width:${width}px;height:${height}px;transform:scale(${scale})`;
    },
  };
}

/** Clickable screenshots, for a platform that cannot run in this page. */
function createRecorded(current, moved) {
  if (!current().walk) return { stage: h("div", { className: "stage" }, h("p", { className: "muted" }, t.noScreenshot)), controls: [], draw() {}, open() {}, update() {}, layout() {} };
  const clicks = createClicks(current, () => {
    const { page, state } = clicks.where();
    moved(page, state);
  });
  return { ...clicks, open: clicks.show };
}

window.addEventListener("hashchange", () => data && render());
window.addEventListener("resize", () => detail?.layout());
// Pick up the agent's work while the page is in view, and at once when the user comes back to it.
window.addEventListener("focus", () => data && refresh());
document.addEventListener("visibilitychange", () => data && !document.hidden && refresh());
setInterval(() => data && !document.hidden && refresh(), 2000);
load();

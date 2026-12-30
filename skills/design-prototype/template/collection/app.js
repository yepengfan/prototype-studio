import { createClicks, setName } from "./clicks.js";
import { fill, h, option, screenUrl } from "./dom.js";
import { locale, t } from "./strings.js";

document.documentElement.lang = locale;
const app = document.getElementById("app");
const SIZES = {
  web: [["desktop", 1280, 800], ["tablet", 768, 1024], ["phone", 390, 844]],
  mobile: [["phone", 390, 844], ["phone-small", 360, 640], ["phone-large", 430, 932]],
};

const time = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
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

async function load() {
  try {
    const response = await fetch("/api/collection");
    if (!response.ok) throw new Error(String(response.status));
    data = await response.json();
    render();
  } catch {
    detail = null;
    fill(app, h("div", { className: "notice" }, h("p", {}, t.loadFailed), h("button", { className: "button", onclick: load }, t.retry)));
  }
}

function render() {
  const id = location.hash.match(/^#\/p\/([a-z0-9-]+)$/)?.[1];
  const prototype = id && data.prototypes.find((p) => p.id === id);
  if (prototype && detail?.id === id) return detail.update(prototype);
  detail = null;
  window.scrollTo(0, 0);
  if (!id) return renderList();
  if (!prototype) return fill(app, h("div", { className: "notice" }, h("p", {}, t.notFound), h("a", { href: "#/" }, t.back)));
  detail = createDetail(prototype);
  fill(app, detail.root);
  detail.layout();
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
    h("div", { className: `cover ${{ web: "web", "swiftui-mac": "window" }[p.platform] ?? "mobile"}` }, cover ? h("img", { src: screenUrl(p, size, cover), alt: t.screenshotAlt(p.name, t.sizes[size] ?? t.sets[size.split("-")[0]]) }) : h("span", { className: "muted" }, t.noScreenshot)),
    h("div", { className: "card-body" }, h("div", { className: "card-title" }, h("h2", {}, p.name), badge(p.status)), facts(p)));
}

const facts = (p) =>
  h("dl", { className: "facts" }, [
    [t.platformLabel, t.platform[p.platform] ?? p.platform],
    [t.system, p.system],
    [t.missing, p.missing.map((m) => m.name).join(", ") || t.none],
    [t.updated, time(p.updatedAt)],
  ].map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value))));

// ---- Detail ----

function createDetail(initial) {
  let p = initial;
  let page = p.pages[0].id;
  /** "" is the page as it opens; null is a moment between two named screens. */
  let state = "";
  document.title = `${p.name} - ${t.title}`;

  const stateBar = h("div", { className: "states", role: "group", "aria-label": t.states });
  const pageBar = h("div", { className: "tabs", role: "group", "aria-label": t.pages });
  const heading = h("div", { className: "detail-title" });
  const about = h("div", {});
  const moved = (nextPage, nextState) => {
    [page, state] = [nextPage, nextState];
    draw();
    panel.draw();
  };
  const viewer = p.live ? createLive(() => p, () => ({ page, state }), moved) : createRecorded(() => p, moved);
  const opener = createOpener(() => p);
  const panel = createReview(() => p, () => ({ page, state }), () => viewer.look?.());

  function open(nextPage, nextState = "") {
    [page, state] = [nextPage, nextState];
    viewer.open(page, state);
    draw();
    panel.draw();
  }

  function draw() {
    fill(pageBar, ...p.pages.map((x) => option(x.title, x.id === page, () => open(x.id))));
    const states = p.pages.find((x) => x.id === page)?.states ?? [];
    stateBar.hidden = states.length === 0;
    fill(stateBar, h("span", { className: "muted" }, t.states), ...[{ id: "", title: t.defaultState }, ...states].map((s) => option(s.title, s.id === state, () => open(page, s.id))));
    viewer.draw();
    layout();
  }

  /** Show the chosen size in full, scaled down when the window is smaller. */
  function layout() {
    const room = viewer.stage.clientWidth;
    if (room) viewer.layout(room, window.innerHeight - 220);
  }

  function info() {
    fill(heading, h("h1", {}, p.name), badge(p.status));
    fill(about,
      facts(p),
      p.description && h("p", { className: "description" }, p.description),
      p.missing.length > 0 && h("section", {}, h("h3", {}, t.missing), h("ul", { className: "plain" }, p.missing.map((m) => h("li", {}, h("strong", {}, m.name), h("span", {}, m.note))))),
      p.flow.length > 0 && h("section", {}, h("h3", {}, t.flow), h("ol", { className: "plain" }, p.flow.map((f) => h("li", {}, h("strong", {}, `${pageTitle(p, f.from)} → ${pageTitle(p, f.to)}`), h("span", {}, f.action))))),
    );
  }

  const root = h("div", { className: "detail" },
    h("header", { className: "detail-head" }, h("a", { className: "back", href: "#/" }, `← ${t.back}`), heading),
    h("div", { className: "columns" },
      h("section", { className: "viewer" }, pageBar, h("div", { className: "controls" }, viewer.controls, p.open && opener.button), opener.message, stateBar, viewer.stage, viewer.next, p.open && h("p", { className: "muted recorded" }, t.recordedWindow)),
      h("aside", { className: "side" }, panel.root, h("section", { className: "box" }, h("h2", {}, t.about), about))));
  info();
  if (p.walk) viewer.open(page, state);
  draw();

  return {
    id: p.id,
    root,
    layout,
    update(next) {
      const changed = next.revision !== p.revision;
      p = next;
      const current = p.pages.find((x) => x.id === page);
      if (!current) [page, state] = [p.pages[0].id, ""];
      else if (state && !current.states?.some((x) => x.id === state)) state = "";
      if (changed) viewer.update(page, state);
      info();
      draw();
      panel.draw();
    },
  };
}

/** Starts the prototype as a real app on this computer, where every control works. */
function createOpener(current) {
  const button = h("button", { className: "button open", onclick: open }, t.openApp);
  const message = h("p", { className: "message opened", role: "status" });
  const say = (text, bad = false) => {
    fill(message, text);
    message.classList.toggle("bad", bad);
  };
  if (current().open !== "yes") {
    button.disabled = true;
    say(t.openFailed[current().open] ?? "", true);
  }

  async function open() {
    const { id, revision } = current();
    button.disabled = true;
    say(t.opening);
    try {
      const response = await post(`/api/prototypes/${id}/open`, { revision });
      if (response.ok) return say(t.opened);
      const { code } = await response.json();
      say(response.status === 409 && !code ? t.stale : (t.openFailed[code] ?? t.openFailed.failed), true);
      if (response.status === 409 && !code) load();
    } catch {
      say(t.openFailed.failed, true);
    } finally {
      button.disabled = false;
    }
  }
  return { button, message };
}

/** A running prototype in a frame, next to its screenshots. */
function createLive(current, where, moved) {
  let mode = "live";
  // A desktop page shrunk onto a phone is unreadable, so start with the phone size there.
  let size = SIZES[current().platform].find(([name]) => window.innerWidth > 600 || name === "phone");
  const origin = new URL(data.previewUrl).origin;

  const address = () => {
    const p = current();
    const { page, state } = where();
    const item = p.pages.find((x) => x.id === page);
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
      shot.alt = t.screenshotAlt(p.pages.find((x) => x.id === page).title, t.sizes[size[0]]);
    }
    // Hide the frame instead of removing it: removing would reload the prototype.
    frame.hidden = mode !== "live";
    shot.hidden = mode === "live" || !has;
    noShot.hidden = mode === "live" || has;
  }

  window.addEventListener("message", (event) => {
    const p = current();
    if (detail?.id !== p.id || event.origin !== origin || event.source !== frame.contentWindow || event.data?.type !== "prototype:page") return;
    if (event.data.page === where().page || !p.pages.some((x) => x.id === event.data.page)) return;
    moved(event.data.page, "");
  });

  return {
    stage: h("div", { className: "stage" }, device),
    controls: [modeBar, sizeBar, alone],
    draw,
    open: () => void (frame.src = address()), // Only the hash changes, so the mock data survives.
    update: () => void (frame.src = address()),
    layout(room, tall) {
      const [, width, height] = size;
      const scale = Math.min(1, room / width, Math.max(480, tall) / height);
      device.style.width = `${width * scale}px`;
      device.classList.toggle("scrolls", mode === "screenshots");
      device.style.height = `${height * scale}px`;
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

const pageTitle = (p, id) => p.pages.find((x) => x.id === id)?.title ?? id;
const stateTitle = (p, page, id) => p.pages.find((x) => x.id === page)?.states?.find((x) => x.id === id)?.title ?? id;
/** What a comment is about, in words. */
const target = (p, { page, state, set }) => (!page ? t.wholeFlow : state ? `${pageTitle(p, page)}: ${stateTitle(p, page, state)}` : pageTitle(p, page)) + (set ? ` (${setName(set)})` : "");

// ---- Review ----

function createReview(current, viewed, look) {
  const key = `draft:${data.project}:${current().id}`;
  // Drafts survive a reload; losing typed comments is worse than a stale one.
  let draft = { comments: [], text: "", page: "", state: "", ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  let message = "";
  let failed = false;
  /** A message belongs to one point in the history; the agent's answer retires it. */
  let messageAt = 0;
  let sending = false;
  /** With clickable screens a new comment is about the one on show, until the user picks or types. */
  let picked = false;
  const follow = () => {
    if (current().live || picked || draft.text.trim()) return;
    const { page, state } = viewed();
    [draft.page, draft.state] = [page, state ?? ""];
  };
  const saveDraft = () => localStorage.setItem(key, JSON.stringify(draft));
  const root = h("section", { className: "box review" });
  const textarea = h("textarea", { rows: 4, id: "comment", placeholder: t.commentPlaceholder, value: draft.text, oninput: () => (Object.assign(draft, { text: textarea.value, set: look() }), saveDraft()) });

  const pending = () => [...draft.comments, ...(draft.text.trim() ? [{ page: draft.page || null, ...(draft.state ? { state: draft.state } : {}), ...(draft.set ? { set: draft.set } : {}), text: draft.text.trim() }] : [])];
  const say = (text, bad = false) => {
    message = text;
    failed = bad;
    messageAt = current().history.length;
    draw();
  };

  async function submit(verdict) {
    const p = current();
    const comments = pending();
    if (verdict === "changes" && !comments.length) {
      say(t.needComment, true);
      return textarea.focus();
    }
    sending = true;
    draw();
    try {
      const response = await post(`/api/prototypes/${p.id}/reviews`, { verdict, comments, revision: p.revision });
      sending = false;
      if (response.status === 409) {
        say(t.stale, true);
        return load();
      }
      if (!response.ok) return say(t.submitFailed, true);
      draft = { comments: [], text: "", page: "", state: "" };
      picked = false;
      textarea.value = "";
      saveDraft();
      data = { ...data, ...(await response.json()) };
      render();
      say(t.submitted[verdict]);
    } catch {
      sending = false;
      say(t.submitFailed, true);
    }
  }

  function draw() {
    const p = current();
    if (p.history.length !== messageAt) message = "";
    const comment = (c) => h("li", {}, h("span", { className: "where" }, target(p, c)), h("p", {}, c.text));
    // The agent may have removed a page since these were written; keep the text, drop the target.
    const keep = (c, none) => {
      const page = p.pages.find((x) => x.id === c.page);
      if (!page) c.page = none;
      if (c.state && !page?.states?.some((x) => x.id === c.state)) delete c.state;
    };
    follow();
    keep(draft, "");
    for (const c of draft.comments) keep(c, null);
    const targets = p.pages.flatMap((x) => [{ page: x.id }, ...(x.states ?? []).map((s) => ({ page: x.id, state: s.id }))]);
    const value = (c) => (c.state ? `${c.page}/${c.state}` : c.page);
    const select = h("select", { id: "target", onchange: () => {
      [draft.page, draft.state = ""] = select.value.split("/");
      picked = true;
      saveDraft();
    } },
      h("option", { value: "" }, t.wholeFlow), targets.map((c) => h("option", { value: value(c) }, target(p, c))));
    select.value = value(draft);
    const blocked = sending || !p.checked;
    const typing = document.activeElement === textarea;
    fill(root,
      h("h2", {}, t.review),
      !p.checked && h("p", { className: "alert" }, t.working),
      draft.comments.length > 0 && h("ul", { className: "comments drafts" }, draft.comments.map((c, i) => {
        const item = comment(c);
        item.append(h("button", { className: "link", onclick: () => (draft.comments.splice(i, 1), saveDraft(), draw()) }, t.remove));
        return item;
      })),
      h("div", { className: "field" }, h("label", { htmlFor: "target" }, t.target), select),
      h("div", { className: "field" }, h("label", { htmlFor: "comment" }, t.comment), textarea),
      h("button", { className: "link", onclick: () => {
        if (!draft.text.trim()) return textarea.focus();
        const { page, state } = viewed();
        draft = { comments: pending(), text: "", page, state: state ?? "" };
        picked = false;
        textarea.value = "";
        message = "";
        saveDraft();
        draw();
        textarea.focus();
      } }, `+ ${t.add}`),
      h("div", { className: "verdicts" },
        h("button", { className: "button warn", disabled: blocked, onclick: () => submit("changes") }, t.requestChanges),
        h("button", { className: "button primary", disabled: blocked, onclick: () => submit("approved") }, t.approve)),
      h("p", { className: failed ? "message bad" : "message", role: "status" }, message),
      h("h3", {}, t.history),
      p.history.length ? h("ol", { className: "history" }, [...p.history].reverse().map((entry) =>
        h("li", { className: entry.type === "revision" ? "revision" : entry.verdict },
          h("div", { className: "entry-head" }, h("strong", {}, entry.type === "revision" ? t.revised : t.status[entry.verdict]), h("time", { dateTime: entry.at }, time(entry.at))),
          entry.type === "revision" ? h("p", {}, entry.note) : h("ul", { className: "comments" }, entry.comments.map(comment)))))
        : h("p", { className: "muted" }, t.noHistory),
    );
    if (typing) textarea.focus();
  }
  draw();
  return { root, draw };
}

window.addEventListener("hashchange", () => data && render());
window.addEventListener("resize", () => detail?.layout());
// Pick up the agent's work when the user comes back to the tab.
window.addEventListener("focus", () => data && load());
load();

import { locale, t } from "./strings.js";

document.documentElement.lang = locale;
const app = document.getElementById("app");
const SIZES = {
  web: [["desktop", 1280, 800], ["tablet", 768, 1024], ["phone", 390, 844]],
  mobile: [["phone", 390, 844], ["phone-small", 360, 640], ["phone-large", 430, 932]],
};

/** Create an element. Text always goes through text nodes, never through HTML. */
function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  return fill(node, ...children);
}

/** Replace a node's children, skipping the empty results of conditions. */
function fill(node, ...children) {
  node.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const time = (iso) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const badge = (status) => h("span", { className: `badge ${status}` }, t.status[status]);
const screenUrl = (p, size, name) => `/screens/${p.id}/${size}/${encodeURIComponent(name)}.png?v=${p.revision}`;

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
  const size = p.platform === "mobile" ? "phone" : "desktop";
  const cover = p.screens[size]?.find((name) => name === p.pages[0].id) ?? p.screens[size]?.[0];
  return h("a", { className: "card", href: `#/p/${p.id}` },
    h("div", { className: `cover ${p.platform}` }, cover ? h("img", { src: screenUrl(p, size, cover), alt: t.screenshotAlt(p.name, t.sizes[size]) }) : h("span", { className: "muted" }, t.noScreenshot)),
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
  let state = "";
  let mode = "live";
  // A desktop page shrunk onto a phone is unreadable, so start with the phone size there.
  let size = SIZES[p.platform].find(([name]) => window.innerWidth > 600 || name === "phone");
  const origin = new URL(data.previewUrl).origin;
  document.title = `${p.name} - ${t.title}`;

  const address = () => {
    const item = p.pages.find((x) => x.id === page);
    const query = new URLSearchParams({ ...item?.params, ...(state ? { state } : {}) }).toString();
    return `${data.previewUrl}${p.id}/index.html?v=${p.revision}#/${page}${query ? `?${query}` : ""}`;
  };

  const frame = h("iframe", { title: p.name, src: address() });
  const shot = h("img", {});
  const noShot = h("p", { className: "muted" }, t.noScreenAtSize);
  const device = h("div", { className: "device" });
  const stage = h("div", { className: "stage" }, device);
  const alone = h("a", { className: "alone", target: "_blank", rel: "noreferrer" }, t.openAlone);
  const pageBar = h("div", { className: "tabs", role: "group", "aria-label": t.pages });
  const stateBar = h("div", { className: "states", role: "group", "aria-label": t.states });
  const modeBar = h("div", { className: "segmented", role: "group", "aria-label": t.mode });
  const sizeBar = h("div", { className: "segmented", role: "group", "aria-label": t.size });
  const heading = h("div", { className: "detail-title" });
  const about = h("div", {});
  const panel = createReview(() => p, () => page);

  const option = (label, on, pick) => h("button", { "aria-pressed": String(on), onclick: pick }, label);

  function open(nextPage, nextState = "") {
    page = nextPage;
    state = nextState;
    frame.src = address(); // Only the hash changes, so the mock data survives.
    draw();
  }

  function draw() {
    fill(pageBar, ...p.pages.map((x) => option(x.title, x.id === page, () => open(x.id))));
    const states = p.pages.find((x) => x.id === page)?.states ?? [];
    stateBar.hidden = states.length === 0;
    fill(stateBar, h("span", { className: "muted" }, t.states), ...[{ id: "", title: t.defaultState }, ...states].map((s) => option(s.title, s.id === state, () => open(page, s.id))));
    fill(modeBar, ...["live", "screenshots"].map((m) => option(t[m], m === mode, () => ((mode = m), draw()))));
    fill(sizeBar, ...SIZES[p.platform].map((s) => option(t.sizes[s[0]], s === size, () => ((size = s), draw()))));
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
    layout();
  }

  /** Show the chosen size in full, scaled down when the window is smaller. */
  function layout() {
    const [, width, height] = size;
    const room = stage.clientWidth;
    if (!room) return;
    const scale = Math.min(1, room / width, Math.max(480, window.innerHeight - 220) / height);
    device.style.width = `${width * scale}px`;
    device.classList.toggle("scrolls", mode === "screenshots");
    device.style.height = `${height * scale}px`;
    frame.style.cssText = `width:${width}px;height:${height}px;transform:scale(${scale})`;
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

  window.addEventListener("message", (event) => {
    if (detail?.id !== p.id || event.origin !== origin || event.source !== frame.contentWindow || event.data?.type !== "prototype:page") return;
    if (event.data.page === page || !p.pages.some((x) => x.id === event.data.page)) return;
    page = event.data.page;
    state = "";
    draw();
    panel.draw();
  });

  device.append(frame, shot, noShot);
  const root = h("div", { className: "detail" },
    h("header", { className: "detail-head" }, h("a", { className: "back", href: "#/" }, `← ${t.back}`), heading),
    h("div", { className: "columns" },
      h("section", { className: "viewer" }, pageBar, h("div", { className: "controls" }, modeBar, sizeBar, alone), stateBar, stage),
      h("aside", { className: "side" }, panel.root, h("section", { className: "box" }, h("h2", {}, t.about), about))));
  info();
  draw();

  return {
    id: p.id,
    root,
    layout,
    update(next) {
      const changed = next.revision !== p.revision;
      p = next;
      if (!p.pages.some((x) => x.id === page)) [page, state] = [p.pages[0].id, ""];
      if (changed) frame.src = address();
      info();
      draw();
      panel.draw();
    },
  };
}

const pageTitle = (p, id) => p.pages.find((x) => x.id === id)?.title ?? id;

// ---- Review ----

function createReview(current, currentPage) {
  const key = `draft:${data.project}:${current().id}`;
  // Drafts survive a reload; losing typed comments is worse than a stale one.
  let draft = { comments: [], text: "", page: "", ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  let message = "";
  let failed = false;
  /** A message belongs to one point in the history; the agent's answer retires it. */
  let messageAt = 0;
  let sending = false;
  const saveDraft = () => localStorage.setItem(key, JSON.stringify(draft));
  const root = h("section", { className: "box review" });
  const textarea = h("textarea", { rows: 4, id: "comment", placeholder: t.commentPlaceholder, value: draft.text, oninput: () => ((draft.text = textarea.value), saveDraft()) });

  const pending = () => [...draft.comments, ...(draft.text.trim() ? [{ page: draft.page || null, text: draft.text.trim() }] : [])];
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
      const response = await fetch(`/api/prototypes/${p.id}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verdict, comments, revision: p.revision }),
      });
      sending = false;
      if (response.status === 409) {
        say(t.stale, true);
        return load();
      }
      if (!response.ok) return say(t.submitFailed, true);
      draft = { comments: [], text: "", page: "" };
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
    const comment = (c) => h("li", {}, h("span", { className: "where" }, c.page ? pageTitle(p, c.page) : t.wholeFlow), h("p", {}, c.text));
    // The agent may have removed a page since these were written; keep the text, drop the target.
    const exists = (id) => p.pages.some((x) => x.id === id);
    if (!exists(draft.page)) draft.page = "";
    for (const c of draft.comments) if (!exists(c.page)) c.page = null;
    const select = h("select", { id: "target", onchange: () => ((draft.page = select.value), saveDraft()) },
      h("option", { value: "" }, t.wholeFlow), p.pages.map((x) => h("option", { value: x.id }, x.title)));
    select.value = draft.page;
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
        draft = { comments: pending(), text: "", page: currentPage() };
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

// The review form: comments, the two verdicts, and the history of reviews. Its
// fields are made once and never replaced, so news from the agent cannot disturb
// what the user is typing, not even in the middle of a Chinese word.
import { h, sync } from "./dom.js";
import { t } from "./strings.js";
import { createPicker, describeTarget, dropMissing, toSend } from "./target.js";
import { approvalNote, notProposed } from "./components.js";
import { createTell } from "./tell.js";

const isVerdict = (entry) => entry.type === "review" || entry.type === "revision";

/**
 * @param api  Talks to the server; see app.js.
 * @param current  The prototype as last loaded.
 * @param viewed  Page and state on show.
 * @param look  Which look of a Mac window is on show.
 */
export function createReview(api, current, viewed, look) {
  const key = `draft:${api.project()}:${current().id}`;
  // Drafts survive a reload; losing typed comments is worse than a stale one.
  let draft = { comments: [], text: "", page: "", state: "", ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  let message = "";
  let failed = false;
  /** A message belongs to one point in the history; the agent's answer retires it. */
  let messageAt = 0;
  let sending = false;
  let updatedAt = 0;
  /** With clickable screens a new comment is about the one on show, until the user picks or types. */
  let picked = false;

  const verdicts = () => current().history.filter(isVerdict);
  const saveDraft = () => localStorage.setItem(key, JSON.stringify(draft));
  const pending = () => [...draft.comments, ...(draft.text.trim() ? [toSend(draft)] : [])];
  const say = (text, bad = false) => {
    message = text;
    failed = bad;
    messageAt = verdicts().length;
    draw();
  };

  const textarea = h("textarea", { rows: 4, id: "comment", placeholder: t.commentPlaceholder, value: draft.text, oninput: () => {
    if (!draft.text.trim()) draft.set = look();
    draft.text = textarea.value;
    saveDraft();
  } });
  const picker = createPicker("target", t.target, (chosen) => {
    Object.assign(draft, chosen);
    picked = true;
    saveDraft();
  });
  const working = h("p", { className: "alert" }, t.working);
  const drafts = h("ul", { className: "comments drafts" });
  const changes = h("button", { className: "button warn", onclick: () => submit("changes") }, t.requestChanges);
  const approve = h("button", { className: "button primary", onclick: () => submit("approved") }, t.approve);
  /** What an approval starts, said before the user clicks. */
  const starts = h("div", { className: "starts", id: "starts" });
  const status = h("p", { className: "message", role: "status" });
  const tell = createTell();
  const list = h("div", {});
  const comment = (c) => h("li", {}, h("span", { className: "where" }, describeTarget(current(), c)), h("p", {}, c.text));

  /** Put the text being written on the list and start a new one. */
  function shelve(next) {
    draft = { comments: pending(), text: "", state: "", ...next };
    picked = false;
    textarea.value = draft.text;
    message = "";
    saveDraft();
    draw();
    textarea.focus();
  }

  async function submit(verdict) {
    if (sending) return;
    // The version changed under the user's hand a moment ago; they cannot have looked at it.
    if (Date.now() - updatedAt < 1000) return say(t.stale, true);
    const p = current();
    const comments = pending();
    if (verdict === "changes" && !comments.length) {
      say(t.needComment, true);
      return textarea.focus();
    }
    sending = true;
    draw();
    try {
      const response = await api.post(`/api/prototypes/${p.id}/reviews`, { verdict, comments, revision: p.revision });
      sending = false;
      if (response.status === 409) {
        say(t.stale, true);
        return api.refresh();
      }
      if (!response.ok) return say(t.submitFailed, true);
      draft = { comments: [], text: "", page: "", state: "" };
      picked = false;
      textarea.value = "";
      saveDraft();
      api.accept(await response.json());
      say(verdict === "approved" ? t.approvedNow : "");
    } catch {
      sending = false;
      say(t.submitFailed, true);
    }
  }

  function draw() {
    const p = current();
    if (verdicts().length !== messageAt) message = "";
    if (!picked && !draft.text.trim()) {
      const { page, state } = viewed();
      // A running prototype moves by itself, so there a page is only meant when the user picks it. A component is opened on purpose.
      Object.assign(draft, !p.live || page.startsWith("+") ? { page, state: state ?? "" } : { page: "", state: "" });
    }
    dropMissing(p, draft, "");
    for (const c of draft.comments) dropMissing(p, c, null);
    picker.draw(p, draft);

    working.hidden = p.checked;
    changes.disabled = approve.disabled = sending || !p.checked;
    const note = approvalNote(p);
    starts.hidden = !note;
    sync(starts, [p.components, p.status], () => note ?? []);
    if (note) approve.setAttribute("aria-describedby", "starts");
    drafts.hidden = !draft.comments.length;
    sync(drafts, [draft.comments, p.pages, p.components], () => draft.comments.map((c, i) => {
      const item = comment(c);
      item.append(h("button", { className: "link", onclick: () => (draft.comments.splice(i, 1), saveDraft(), draw()) }, t.remove));
      return item;
    }));
    status.classList.toggle("bad", failed);
    sync(status, message, () => message);
    const waiting = notProposed(p).length > 0;
    if (p.status === "approved" && waiting) {
      if (p.told) tell.draw(t.moveTold);
      else if (api.listening()) tell.draw(t.moveTelling);
      else tell.draw(t.moveSaved, t.moveText(p.name));
    } else if (p.status !== "changes") tell.draw("");
    else if (p.told) tell.draw(t.changesTold);
    else if (api.listening()) tell.draw(t.changesTelling);
    else tell.draw(t.changesSaved, t.changesText(p.name));

    sync(list, [verdicts(), p.pages, p.components], () => {
      if (!verdicts().length) return h("p", { className: "muted" }, t.noHistory);
      return h("ol", { className: "history" }, verdicts().reverse().map((entry) =>
        h("li", { className: entry.type === "revision" ? "revision" : entry.verdict },
          h("div", { className: "entry-head" }, h("strong", {}, entry.type === "revision" ? t.revised : t.status[entry.verdict]), h("time", { dateTime: entry.at }, api.time(entry.at))),
          entry.type === "revision" ? h("p", {}, entry.note) : h("ul", { className: "comments" }, entry.comments.map(comment)))));
    });
  }

  const root = h("section", { className: "box review" },
    h("h2", {}, t.review),
    working,
    drafts,
    picker.field,
    h("div", { className: "field" }, h("label", { htmlFor: "comment" }, t.comment), textarea),
    h("button", { className: "link", onclick: () => {
      if (!draft.text.trim()) return textarea.focus();
      const { page, state } = viewed();
      shelve({ page, state: state ?? "" });
    } }, `+ ${t.add}`),
    starts,
    h("div", { className: "verdicts" }, changes, approve),
    status,
    tell.root,
  );
  draw();
  return {
    root,
    history: h("section", { className: "box" }, h("h2", {}, t.history), list),
    draw,
    /** Another version is on show than a moment ago. */
    updated() {
      updatedAt = Date.now();
      say(t.stale, true);
    },
    /** Start a comment from elsewhere. What the user was writing goes on the list. */
    write(next) {
      shelve(next);
      picked = true;
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      root.scrollIntoView({ block: "nearest" });
    },
  };
}

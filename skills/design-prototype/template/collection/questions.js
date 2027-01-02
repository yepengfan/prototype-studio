// Questions about the prototype and the agent's answers. As in the review form,
// fields and conversations are made once: an answer is added beside what the user
// is typing, and nothing they have open is moved or replaced.
import { h, sync } from "./dom.js";
import { t } from "./strings.js";
import { describeTarget, dropMissing, pageTitle, stateTitle, toSend, viewsOf } from "./target.js";
import { createTell } from "./tell.js";

/** An agent that was told and is still silent after this may be gone. */
const LATE = 3 * 60_000;

const isAnswer = (message) => message.type === "answer";
const answersOf = (p) => p.questions.flatMap((thread) => thread.messages.filter(isAnswer));
const seenKey = (project, p) => `seen:${project}:${p.id}`;
const seenBefore = (project, p) => Number(localStorage.getItem(seenKey(project, p)) ?? 0);

const isInView = (node) => {
  const { top } = node.getBoundingClientRect();
  return top >= 0 && top < window.innerHeight - 60;
};

/** For the card: questions without an answer, and answers the user has not looked at. */
export function questionMarks(project, p) {
  const open = p.questions.filter((thread) => thread.open).length;
  const fresh = Math.max(0, answersOf(p).length - seenBefore(project, p));
  if (!open && !fresh) return null;
  return h("p", { className: "marks" }, fresh > 0 && h("span", { className: "mark fresh" }, t.newAnswers(fresh)), open > 0 && h("span", { className: "mark" }, t.openQuestions(open)));
}

/**
 * @param api  Talks to the server; see app.js.
 * @param current  The prototype as last loaded.
 * @param viewed  Page, state and version on show.
 * @param look  Which look of a Mac window is on show.
 * @param onChange  Turn a conversation into a comment of the review.
 */
export function createQuestions(api, current, viewed, look, onChange) {
  const key = `questions:${api.project()}:${current().id}`;
  let draft = { text: "", page: "", state: "", replies: {}, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  let sending = false;
  /** Answers that were new when this page was opened, or came since. */
  const old = seenBefore(api.project(), current());
  let count = null;
  const threads = new Map();
  const saveDraft = () => localStorage.setItem(key, JSON.stringify(draft));

  const textarea = h("textarea", { rows: 2, id: "question", "aria-describedby": "about", placeholder: t.questionPlaceholder, value: draft.text, oninput: () => {
    if (!draft.text.trim()) draft.set = look();
    draft.text = textarea.value;
    saveDraft();
  } });
  const about = h("p", { className: "about", id: "about" });
  const status = h("p", { className: "message", role: "status" });
  const tell = createTell();
  const list = h("div", { className: "threads" });
  /** `quiet`: only for screen readers, because it can be seen anyway. */
  const say = (text, bad = false, quiet = false) => {
    status.classList.toggle("bad", bad);
    status.classList.toggle("quiet", quiet);
    sync(status, text, () => text);
  };

  /** @returns whether it was saved; what the user wrote is only cleared then. */
  async function send(question) {
    if (sending) return false;
    sending = true;
    try {
      const response = await api.post(`/api/prototypes/${current().id}/questions`, { ...question, revision: viewed().version });
      if (response.ok) {
        say(t.asked);
        return await response.json();
      }
      say(response.status === 409 ? t.askStale : t.askFailed, true);
      if (response.status === 409) api.refresh();
    } catch {
      say(t.askFailed, true);
    } finally {
      sending = false;
    }
    return false;
  }

  async function ask() {
    if (!draft.text.trim()) {
      say(t.needQuestion, true);
      return textarea.focus();
    }
    const sent = draft.text;
    const next = await send(toSend(draft));
    if (!next) return;
    // Only what was sent: the user may have typed on in the meantime.
    draft.text = textarea.value = textarea.value === sent ? "" : textarea.value;
    saveDraft();
    api.accept(next);
  }

  function createThread(id) {
    let thread;
    const where = h("span", { className: "where" });
    const mark = h("span", { className: "mark" });
    const first = h("p", { className: "asked" });
    const messages = h("ol", { className: "messages" });
    const actions = h("div", { className: "actions" });
    const field = h("textarea", { rows: 2, id: `reply-${id}`, value: draft.replies[id] ?? "", oninput: () => ((draft.replies[id] = field.value), saveDraft()) });
    const reply = h("div", { className: "reply", hidden: !draft.replies[id] },
      h("label", { htmlFor: `reply-${id}` }, t.askBack), field,
      h("div", { className: "actions" }, h("button", { className: "button small", onclick: async () => {
        const sent = field.value;
        if (!sent.trim()) return field.focus();
        const next = await send({ thread: id, text: sent });
        if (!next) return;
        if (field.value === sent) close();
        api.accept(next);
      } }, t.ask), h("button", { className: "link", onclick: () => close() }, t.cancel)));
    const back = h("button", { className: "link", onclick: () => {
      reply.hidden = false;
      field.focus();
    } }, t.askBack);
    actions.append(back);
    /** The question an answer belongs to, and what the agent suggested there, as a comment. */
    const change = (answer) => {
      const asked = thread.messages.find((m) => m.id === answer.question);
      onChange({ page: thread.page ?? "", state: thread.state ?? "", set: thread.set, text: t.fromQuestion(asked.text, answer.suggestion) });
    };

    function close() {
      field.value = "";
      delete draft.replies[id];
      saveDraft();
      reply.hidden = true;
      back.focus();
    }

    const message = (m) =>
      h("li", { className: m.type },
        h("div", { className: "entry-head" }, h("strong", {}, isAnswer(m) ? t.agent : t.you), h("time", { dateTime: m.at }, api.time(m.at))),
        h("p", {}, m.text),
        m.suggestion && h("div", { className: "suggestion" }, h("strong", {}, t.suggestion), h("p", {}, m.suggestion)),
        isAnswer(m) && h("button", { className: "link", onclick: () => change(m) }, t.toChange));

    const body = h("div", { className: "thread-body" }, messages, actions, reply);
    const root = h("details", { className: "thread" }, h("summary", {}, h("span", { className: "entry-head" }, where, mark), first), body);
    return {
      root,
      draw(next, fresh, arrived) {
        const added = !thread || next.messages.length !== thread.messages.length;
        thread = next;
        const p = current();
        const about = describeTarget(p, next) + (next.revision === viewed().version ? "" : `. ${t.earlier}`);
        sync(where, about, () => about);
        const [name, words] = next.open ? ["", t.waiting] : fresh ? ["fresh", t.newAnswer] : ["done", t.answered];
        mark.className = `mark ${name}`;
        sync(mark, words, () => words);
        sync(first, next.messages[0].text, () => next.messages[0].text);
        sync(messages, next.messages, () => next.messages.slice(1).map(message));
        body.hidden = next.messages.length < 2;
        actions.hidden = !next.messages.some(isAnswer);
        // Open what needs reading; leave alone what the user opened or closed since.
        if (added && (next.open || fresh || arrived)) root.open = true;
      },
    };
  }

  function draw() {
    const p = current();
    // It is about what is on show, until the user starts to write.
    if (!draft.text.trim() || !viewsOf(p).some((x) => x.id === draft.page)) {
      const { page, state } = viewed();
      Object.assign(draft, { page, state: state ?? "" });
    }
    dropMissing(p, draft, "");
    const words = draft.page ? [pageTitle(p, draft.page), draft.state && stateTitle(p, draft.page, draft.state)].filter(Boolean).join(", ") : t.wholeFlow;
    sync(about, words, () => t.askAbout(words));

    const answers = answersOf(p).sort((a, b) => a.at.localeCompare(b.at));
    const fresh = new Set(answers.slice(old));
    const arrived = new Set(count === null ? [] : answers.slice(count));
    for (const thread of p.questions) {
      if (!threads.has(thread.id)) {
        threads.set(thread.id, createThread(thread.id));
        list.prepend(threads.get(thread.id).root); // Newest first, and nothing is ever moved.
      }
      const has = (set) => thread.messages.some((m) => set.has(m));
      threads.get(thread.id).draw(thread, has(fresh), has(arrived));
      const answer = thread.messages.findLast((m) => arrived.has(m));
      if (answer) say(t.answerArrived(thread.messages.find((m) => m.id === answer.question).text.slice(0, 80)), false, isInView(threads.get(thread.id).root));
    }
    count = answers.length;
    if (!document.hidden) localStorage.setItem(seenKey(api.project(), p), String(count));

    const open = p.questions.filter((thread) => thread.open);
    const untold = open.some((thread) => !thread.told);
    const late = open.some((thread) => Date.now() - Date.parse(thread.messages.findLast((m) => m.type === "question").at) > LATE);
    if (!open.length) tell.draw("");
    else if (untold && api.listening()) tell.draw(t.askTelling);
    else if (untold) tell.draw(t.askSaved, t.askText(p.name));
    else if (late) tell.draw(t.askLate, t.askText(p.name));
    else tell.draw(t.askTold);
    // The line above says more than "saved".
    if (open.length && status.textContent === t.asked) say("");
  }

  const root = h("section", { className: "box questions" },
    h("h2", {}, t.questions),
    h("p", { className: "muted hint-line" }, t.askHint),
    about,
    h("div", { className: "field" }, h("label", { htmlFor: "question" }, t.question), textarea),
    h("button", { className: "button small", onclick: ask }, t.ask),
    status,
    tell.root,
    list,
  );
  draw();
  return { root, draw };
}

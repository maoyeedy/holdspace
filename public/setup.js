// Stays JavaScript: Chrome loads the setup page directly from disk, with no build step.
// Setup page logic (setup.html): edits this event's booth.toml as you type, and lists the
// answers as they arrive.
/** @returns {any} */
const $ = (id) => document.getElementById(id);
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"];
const POLL_MS = 5000;
let state = await (await fetch("/api/setup")).json();
/** The cards as edited, including ones not complete enough to save yet. */
let cards = [];
/** The answers shown, oldest first, as /api/entries returns them. */
let entries = [];
let saveTimer = 0;

function status(text, bad = false) {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
}

function show() {
  $("title").value = state.cfg.title;
  showName();
  $("files").textContent = `Saved in ${state.folder}`;
  cards = state.cfg.cards.map((c) => ({ ...c }));
  renderCards();
}

const complete = (g) => g.name.trim() && g.question.trim();
const missing = (g) => (!g.name.trim() && !g.question.trim() ? "a name and a question" : !g.name.trim() ? "a name" : !g.question.trim() ? "a question" : "");

function renderCards() {
  const els = cards.map((g, i) => {
    const card = /** @type {HTMLElement} */ ($("card-tpl").content.firstElementChild.cloneNode(true));
    const q = (sel) => card.querySelector(sel);
    card.style.setProperty("--c", g.color);
    q(".num").textContent = String(i + 1);
    q(".name").value = g.name;
    q(".q").value = g.question;
    q(".hints").value = g.hints.join(", ");
    const pending = () => {
      q(".pending").textContent = `Add ${missing(g)} to show it on the booth.`;
      q(".pending").hidden = Boolean(complete(g));
      // one window per card: only for a saved card, and only when there is a choice to skip
      q(".solo").hidden = !g.id || cards.length < 2;
      q(".solo").href = `/?card=${g.id}`;
    };
    pending();
    const edited = () => {
      g.name = q(".name").value;
      g.question = q(".q").value;
      g.hints = q(".hints")
        .value.split(",")
        .map((h) => h.trim())
        .filter(Boolean);
      pending();
      queueSave();
    };
    for (const sel of [".name", ".q", ".hints"]) q(sel).addEventListener("input", edited);
    q(".remove").hidden = cards.length === 1; // the booth always has a card
    q(".remove").onclick = () => {
      cards.splice(i, 1);
      renderCards();
      queueSave();
    };
    return card;
  });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add";
  add.textContent = "+ Add card";
  add.hidden = cards.length >= 8; // MAX_CARDS in src/lib.js
  add.onclick = () => {
    cards.push({ id: "", name: "", question: "", color: PALETTE[cards.length % PALETTE.length], hints: [] });
    renderCards();
    /** @type {HTMLInputElement} */ ($("cards").querySelectorAll(".name")[cards.length - 1]).focus();
  };
  $("cards").replaceChildren(...els, add);
}

function queueSave() {
  status("Saving...");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
}

async function save() {
  const body = { title: $("title").value, cards: cards.filter(complete) };
  if (!body.cards.length) return status("Not saved: the booth needs a card with a name and a question", true);
  const res = await fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return status("Not saved: holdspace is not running", true);
  const out = await res.json();
  if (!res.ok) return status(`Not saved: ${out.error}`, true);
  state = out;
  // A new card keeps the id the server gave it, so the next save does not make another.
  let gotId = false;
  for (const g of cards) {
    if (g.id || !complete(g)) continue;
    g.id = state.cfg.cards.find((s) => s.name === g.name && s.question === g.question)?.id ?? "";
    gotId ||= Boolean(g.id);
  }
  if (gotId) for (const [i, el] of [...$("cards").querySelectorAll(".s-card")].entries()) updateSolo(el, cards[i]);
  renderAnswers(true); // card names may have changed
  status("Saved");
}

/** Shows a card's own-window link once it has an id, without touching its fields. */
function updateSolo(el, g) {
  const a = el.querySelector(".solo");
  a.hidden = !g.id || cards.length < 2;
  a.href = `/?card=${g.id}`;
}

// Answers: newest first. Entries are only ever appended, so new ones are the tail of the file;
// they go in at the top without rebuilding the list, and the card editors are never touched.
const when = (ts) => {
  const d = new Date(ts);
  const today = d.toDateString() === new Date().toDateString();
  return today ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

function answerEl(e, fresh) {
  const li = /** @type {HTMLElement} */ ($("answer-tpl").content.firstElementChild.cloneNode(true));
  /** @type {(sel: string) => any} */
  const q = (sel) => li.querySelector(sel);
  const id = e.card ?? e.game ?? null;
  const card = state.cfg.cards.find((c) => c.id === id);
  li.style.setProperty("--c", card?.color ?? "var(--soft)");
  q(".a-card").textContent = card?.name ?? id ?? "-";
  q(".a-card").title = e.question ?? "";
  q("time").textContent = when(e.ts);
  q("time").dateTime = e.ts;
  q(".a-unsent").hidden = !e.unsent;
  q(".a-text").textContent = e.text;
  li.classList.toggle("unsent", Boolean(e.unsent));
  li.classList.toggle("fresh", fresh);
  return li;
}

function renderAnswers(all, added = []) {
  if (all) $("answers").replaceChildren(...entries.map((e) => answerEl(e, false)).reverse());
  else $("answers").prepend(...added.map((e) => answerEl(e, true)).reverse());
  $("count").textContent = entries.length ? String(entries.length) : "";
  $("empty").hidden = entries.length > 0;
  $("csv").hidden = entries.length === 0;
}

async function pollAnswers() {
  if (document.hidden) return;
  const now = await fetch("/api/entries").then(
    (r) => r.json(),
    () => null,
  );
  if (!now) return status("holdspace is not running", true);
  if ($("status").classList.contains("bad") && $("status").textContent === "holdspace is not running") status("Saves as you type");
  if (now.length === entries.length) return;
  const grew = now.length > entries.length && entries.length > 0;
  const added = now.slice(entries.length);
  entries = now;
  renderAnswers(!grew, added);
}

// The header names the event by its title, as the booth does; the folder name is only for paths.
function showName() {
  const name = $("title").value.trim() || state.event;
  $("event").textContent = name;
  document.title = `${name} -- holdspace`;
}
$("title").addEventListener("input", () => {
  showName();
  queueSave();
});
show();
renderAnswers(true);
await pollAnswers();
setInterval(pollAnswers, POLL_MS);
document.addEventListener("visibilitychange", pollAnswers);

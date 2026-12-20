// Stays JavaScript: Chrome loads the setup page directly from disk, with no build step.
// Setup page logic (setup.html): edits this event's booth.toml as you type, and lists the
// answers as they arrive.
/** @returns {any} */
const $ = (id) => document.getElementById(id);
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"];
const POLL_MS = 5000;
/** The loaded setup state; null until boot() succeeds. */
let state = null;
/** The cards as edited, including ones not complete enough to save yet. */
let cards = [];
/** The answers shown, oldest first, as /api/entries returns them. */
let entries = [];
let saveTimer = 0;
let saving = false;
/** A newer edit arrived while a save was in flight; save again once it settles. */
let saveAgain = false;
/** A red "Not saved" is showing and its edit is still unsaved. */
let saveBad = false;
let polling = false;
let pollError = "";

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
  if (saving) saveAgain = true; // the edit is already newer, even before its debounce fires
  status("Saving...");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
}

/** Shows a red save failure; the edit stays unsaved until the next save succeeds. */
function failSave(text) {
  saveBad = true;
  status(text, true);
}

async function save() {
  if (saving) {
    saveAgain = true; // a newer edit is waiting; save again when this one settles
    return;
  }
  saving = true;
  const completeCards = cards.filter(complete);
  const body = { title: $("title").value, cards: completeCards };
  try {
    if (!body.cards.length) return failSave("Not saved: the booth needs a card with a name and a question");
    const res = await fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res) return failSave("Not saved: holdspace is not running");
    let out = null;
    try {
      out = await res.json();
    } catch {
      out = null; // a non-JSON response is not a config this page can apply
    }
    if (!res.ok) {
      const message = out && typeof out === "object" && typeof out.error === "string" ? out.error : "holdspace sent an unreadable response";
      return failSave(`Not saved: ${message}`);
    }
    if (!out || typeof out !== "object" || !out.cfg || !Array.isArray(out.cfg.cards)) return failSave("Not saved: holdspace sent an unreadable response");
    // The server preserves complete-card order, so identical names still get their own ids.
    // The ids go to the cards this save captured, even when a newer edit is waiting.
    let gotId = false;
    for (const [i, g] of completeCards.entries()) {
      if (g.id) continue;
      g.id = out.cfg.cards[i]?.id ?? "";
      gotId ||= Boolean(g.id);
    }
    if (gotId) for (const [i, el] of [...$("cards").querySelectorAll(".s-card")].entries()) updateSolo(el, cards[i]);
    if (saveAgain) return; // stale: a newer edit is unsaved, so no state and no "Saved" from this response
    state = out;
    saveBad = false;
    updateAnswerCards(); // card names may have changed; refresh the labels, never rebuild the list
    status("Saved");
  } finally {
    saving = false;
    if (saveAgain) {
      saveAgain = false;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 500);
    }
  }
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

/** Fills an answer element's card label from the entry and the current config. */
function labelAnswer(li, e) {
  const id = e.card ?? e.game ?? null;
  const card = state.cfg.cards.find((c) => c.id === id);
  li.style.setProperty("--c", card?.color ?? "var(--soft)");
  const label = li.querySelector(".a-card");
  label.textContent = card?.name ?? id ?? "-";
  label.title = e.question ?? "";
}

function answerEl(e, fresh) {
  const li = /** @type {HTMLElement} */ ($("answer-tpl").content.firstElementChild.cloneNode(true));
  /** @type {(sel: string) => any} */
  const q = (sel) => li.querySelector(sel);
  labelAnswer(li, e);
  q("time").textContent = when(e.ts);
  q("time").dateTime = e.ts;
  q(".a-unsent").hidden = !e.unsent;
  q(".a-text").textContent = e.text;
  li.classList.toggle("unsent", Boolean(e.unsent));
  li.classList.toggle("fresh", fresh);
  return li;
}

/** Refreshes the card labels of the answers on the page after a save, without rebuilding the list. */
function updateAnswerCards() {
  const els = $("answers").querySelectorAll(".answer");
  for (let i = 0; i < els.length; i++) {
    const e = entries[entries.length - 1 - i]; // the list shows newest first
    if (e) labelAnswer(els[i], e);
  }
}

function renderAnswers(all, added = []) {
  if (all) $("answers").replaceChildren(...entries.map((e) => answerEl(e, false)).reverse());
  else $("answers").prepend(...added.map((e) => answerEl(e, true)).reverse());
  $("count").textContent = entries.length ? String(entries.length) : "";
  $("empty").hidden = entries.length > 0;
  $("csv").hidden = entries.length === 0;
}

async function pollAnswers() {
  if (document.hidden || polling) return;
  polling = true;
  try {
    const res = await fetch("/api/entries").catch(() => null);
    if (!res) {
      pollError = "holdspace is not running";
      if (!saveBad) status(pollError, true);
      return;
    }
    let now = null;
    try {
      now = await res.json();
    } catch {
      now = null; // malformed JSON: keep the last good answers
    }
    if (!res.ok || !Array.isArray(now)) {
      const detail = !res.ok && now && typeof now === "object" && typeof now.error === "string" ? now.error : "holdspace sent an unreadable response";
      pollError = `Could not read answers: ${detail}`;
      if (!saveBad) status(pollError, true);
      return;
    }
    // Entries are only appended, so the already-rendered prefix must be unchanged: a shrunk
    // file or any edit to it is an error. Keep the last good list and DOM; a later poll with
    // the original prefix back recovers and prepends only true additions.
    const prefix = now.slice(0, entries.length);
    const intact = prefix.length === entries.length && prefix.every((e, i) => JSON.stringify(e) === JSON.stringify(entries[i]));
    if (!intact) {
      pollError = "Could not read answers: the answers file changed";
      if (!saveBad) status(pollError, true);
      return;
    }
    if (pollError && !saveBad && $("status").textContent === pollError) status("Saves as you type");
    pollError = "";
    if (now.length === entries.length) return;
    const grew = now.length > entries.length && entries.length > 0;
    const added = now.slice(entries.length);
    entries = now;
    renderAnswers(!grew, added);
  } finally {
    polling = false;
  }
}

// The header names the event by its title, as the booth does; the folder name is only for paths.
function showName() {
  const name = $("title").value.trim() || state.event;
  $("event").textContent = name;
  document.title = `${name} -- holdspace`;
}

/** Loads the initial setup state. Any failure shows the red status and arms no polling. */
async function boot() {
  const res = await fetch("/api/setup").catch(() => null);
  let out = null;
  if (res) {
    try {
      out = await res.json();
    } catch {
      out = null; // a non-JSON response is not a setup this page can use
    }
  }
  if (!res) {
    status("holdspace is not running", true);
    return false;
  }
  if (!res.ok) {
    const message = out && typeof out === "object" && typeof out.error === "string" ? out.error : "holdspace sent an unreadable response";
    status(`Could not load setup: ${message}`, true);
    return false;
  }
  if (!out || typeof out !== "object" || !out.cfg || !Array.isArray(out.cfg.cards)) {
    status("Could not load setup: holdspace sent an unreadable response", true);
    return false;
  }
  state = out;
  return true;
}

if (await boot()) {
  $("title").addEventListener("input", () => {
    showName();
    queueSave();
  });
  show();
  renderAnswers(true);
  await pollAnswers();
  setInterval(pollAnswers, POLL_MS);
  document.addEventListener("visibilitychange", pollAnswers);
}

// Setup page logic (setup.html): edits this event's booth.toml and saves as you type.
/** @returns {any} */
const $ = (id) => document.getElementById(id);
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"];
let state = await (await fetch("/api/setup")).json();
/** The cards as edited, including ones not complete enough to save yet. */
let cards = [];
let saveTimer = 0;

function status(text, bad = false) {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
}

function show() {
  $("title").value = state.cfg.title;
  cards = state.cfg.cards.map((c) => ({ ...c }));
  renderCards();
  showFiles();
}

function showFiles() {
  $("results").textContent = `Results (${state.entries})`;
  $("files").replaceChildren(`Config: ${state.config}`, document.createElement("br"), `Entries: ${state.dataFile}`);
}

const complete = (g) => g.name.trim() && g.question.trim();

function renderCards() {
  const els = cards.map((g, i) => {
    const card = /** @type {HTMLElement} */ ($("card-tpl").content.firstElementChild.cloneNode(true));
    const q = (sel) => card.querySelector(sel);
    card.style.setProperty("--c", g.color);
    q(".num").textContent = String(i + 1);
    q(".color").value = g.color;
    q(".name").value = g.name;
    q(".q").value = g.question;
    q(".hints").value = g.hints.join(", ");
    q(".pending").hidden = Boolean(complete(g));
    const edited = () => {
      g.name = q(".name").value;
      g.question = q(".q").value;
      g.hints = q(".hints").value.split(",").map((h) => h.trim()).filter(Boolean);
      q(".pending").hidden = Boolean(complete(g));
      queueSave();
    };
    for (const sel of [".name", ".q", ".hints"]) q(sel).addEventListener("input", edited);
    q(".color").addEventListener("input", () => {
      g.color = q(".color").value;
      card.style.setProperty("--c", g.color);
      queueSave();
    });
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
  if (!body.cards.length) return status("Not saved: a card needs a name and a question", true);
  const res = await fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) return status(`Not saved: ${out.error}`, true);
  state = out;
  // A new card keeps the id the server gave it, so the next save does not make another.
  for (const g of cards) if (!g.id && complete(g)) g.id = state.cfg.cards.find((s) => s.name === g.name && s.question === g.question)?.id ?? "";
  showFiles();
  status("Saved");
}

$("title").addEventListener("input", queueSave);
show();

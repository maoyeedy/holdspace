// Setup page logic (setup.html): edits the live event's booth.toml and saves as you type.
/** @returns {any} */
const $ = (id) => document.getElementById(id);
const PALETTE = ["#4f7d4b", "#d9534a", "#3d6f9e", "#c07a2c", "#7a5aa6", "#2f7f7a"];
let state = await (await fetch("/api/setup")).json();
/** The games as edited, including ones not complete enough to save yet. */
let games = [];
let saveTimer = 0;

function status(text, bad = false) {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
}

function show() {
  const { cfg, events } = state;
  $("title").value = cfg.title;
  $("question").value = cfg.question;
  games = cfg.games.map((g) => ({ ...g }));
  if (events) {
    $("event-row").hidden = false;
    $("event").replaceChildren(...events.map((e) => new Option(e.title, e.event, false, e.event === cfg.event)));
  }
  renderGames();
  showFiles();
}

function showFiles() {
  $("results").textContent = `Results (${state.entries})`;
  $("files").replaceChildren(`Config: ${state.config}`, document.createElement("br"), `Entries: ${state.dataFile}`);
}

const complete = (g) => g.name.trim() && g.question.trim();

function renderGames() {
  const cards = games.map((g, i) => {
    const card = /** @type {HTMLElement} */ ($("game-card").content.firstElementChild.cloneNode(true));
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
    q(".remove").onclick = () => {
      games.splice(i, 1);
      renderGames();
      queueSave();
    };
    return card;
  });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add";
  add.textContent = "+ Add game";
  add.onclick = () => {
    games.push({ id: "", name: "", question: "", color: PALETTE[games.length % PALETTE.length], hints: [] });
    renderGames();
    /** @type {HTMLInputElement} */ ($("games").querySelectorAll(".name")[games.length - 1]).focus();
  };
  $("games").replaceChildren(...cards, add);
  // With no games the booth asks one question; with games, each card has its own.
  $("general").hidden = games.length > 0;
}

function queueSave() {
  status("Saving...");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
}

async function save() {
  const body = { title: $("title").value, question: $("question").value, games: games.filter(complete) };
  const res = await fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) return status(`Not saved: ${out.error}`, true);
  state = out;
  // A new game keeps the id the server gave it, so the next save does not make another.
  for (const g of games) if (!g.id && complete(g)) g.id = state.cfg.games.find((s) => s.name === g.name && s.question === g.question)?.id ?? "";
  showFiles();
  status("Saved");
}

/** Switches or creates an event; anything unsaved is saved first. */
async function post(path, body) {
  clearTimeout(saveTimer);
  await save();
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) return status(out.error, true);
  state = out;
  show();
  status(`Now on the booth: ${state.cfg.title}`);
}

$("title").addEventListener("input", queueSave);
$("question").addEventListener("input", queueSave);
$("event").addEventListener("change", () => post("/api/current", { event: $("event").value }));
$("new-event").onclick = () => post("/api/events", { title: "New event" }).then(() => $("title").select());
show();

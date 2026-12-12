import { MIN_CHROME, createTalker, installLocal, localStatus } from "./speech.js";

const IDLE_MS = 60_000; // a forgotten draft is saved (marked unsent) and the stand resets
const SENT_MS = 2_500;

const $ = (id) => document.getElementById(id);
const cfg = await (await fetch("/api/config")).json();
let game = null;
let idleTimer = 0;
let talker = null;
let sentTimer = 0;
// ?game=<id> or ?game=<1-based index> pins the stand to one game: no picker, no thanks screen.
const pinned = (() => {
  const want = new URLSearchParams(location.search).get("game");
  if (!want) return null;
  return cfg.games.find((g) => g.id === want) ?? cfg.games[Number(want) - 1] ?? null;
})();
const PLACEHOLDER = "anything goes -- a wish, a gripe, a weird idea";

$("title").textContent = cfg.title;

function show(id) {
  for (const s of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".screen"))) s.hidden = s.id !== id;
  document.body.dataset.screen = id;
}

function setAccent(color) {
  document.documentElement.style.setProperty("--accent", color ?? "#2b3a2c");
}

function renderGames() {
  $("games").replaceChildren(
    ...cfg.games.map((g, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "card";
      b.style.setProperty("--c", g.color);
      b.innerHTML = `<kbd></kbd><span></span>`;
      b.querySelector("kbd").textContent = String(i + 1);
      b.querySelector("span").textContent = g.name;
      b.onclick = () => ask(g);
      return b;
    }),
  );
}

function home() {
  talker?.clear();
  game = null;
  setAccent(null);
  if (pinned) return ask(pinned);
  if (cfg.games.length === 1) return ask(cfg.games[0]);
  if (cfg.games.length === 0) return ask(null);
  show("pick");
}

function ask(g) {
  game = g;
  setAccent(g?.color);
  $("game-name").textContent = g ? g.name : cfg.title;
  $("question").textContent = g ? g.question : cfg.question;
  $("placeholder").textContent = PLACEHOLDER;
  document.body.classList.remove("just-sent");
  $("error").hidden = true;
  talker?.clear();
  render("", "");
  show("ask");
}

function render(said, live) {
  $("said").textContent = said;
  $("live").textContent = live ? (said ? " " : "") + live : "";
  const bar = $("bar");
  bar.scrollTop = bar.scrollHeight; // newest words stay in view; older ones fade out at the top
  const has = Boolean(said || live);
  $("placeholder").hidden = has;
  document.body.classList.toggle("has-text", has);
  poke();
}

function poke() {
  clearTimeout(idleTimer);
  if (document.body.dataset.screen !== "ask") return;
  idleTimer = setTimeout(async () => {
    if (talker?.busy()) return poke();
    const text = talker?.text() ?? "";
    if (text) await save(text, true);
    if (noPicker()) ask(game);
    else home();
  }, IDLE_MS);
}

async function save(text, unsent = false) {
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // event and question: the server keeps the answer with what this kiosk showed, even if the
    // setup page has changed the config since this page loaded
    body: JSON.stringify({ event: cfg.event, game: game?.id ?? null, question: game ? game.question : cfg.question, text, unsent }),
  });
  if (!res.ok) throw new Error((await res.json()).error ?? res.statusText);
}

async function send() {
  if (!talker || talker.holding()) return;
  await talker.settled(); // let the last words land
  const text = talker?.text().trim() ?? "";
  if (!text) {
    $("bar").classList.remove("nudge");
    void $("bar").offsetWidth;
    $("bar").classList.add("nudge");
    return;
  }
  try {
    await save(text);
  } catch (err) {
    showError(`Could not save (${err.message}). Please tell the person at the booth.`);
    return;
  }
  talker.clear();
  if (noPicker()) {
    // stay on the question: the same visitor can keep talking, the next one just steps up
    $("placeholder").textContent = "Sent -- thank you! Hold SPACE to say more.";
    document.body.classList.add("just-sent");
    clearTimeout(sentTimer);
    sentTimer = setTimeout(() => {
      $("placeholder").textContent = PLACEHOLDER;
      document.body.classList.remove("just-sent");
    }, 6000);
    return;
  }
  show("sent"); // SPACE here goes straight back to the same question
  clearTimeout(sentTimer);
  sentTimer = setTimeout(home, SENT_MS);
}

const noPicker = () => Boolean(pinned) || cfg.games.length < 2;

function showError(msg) {
  $("error").textContent = msg;
  $("error").hidden = false;
}

const ERRORS = {
  "not-allowed": "The microphone is blocked. Please tell the person at the booth.",
  "audio-capture": "No microphone found. Please tell the person at the booth.",
  "language-not-supported": "Speech model missing. Please tell the person at the booth.",
};

async function boot() {
  const status = await localStatus(cfg.lang);
  if (status === "available") {
    talker = createTalker({
      track: (await /** @type {any} */ (window).__micTrack?.()) ?? null, // test switch (ptt-check): a fake mic; else Chrome's default mic
      lang: cfg.lang,
      hints: cfg.games.flatMap((g) => g.hints),
      debug: window.__debug ?? null, // set before the page loads to get the recognizer's event log
      onText: render,
      onState(state, detail) {
        document.body.dataset.mic = state;
        if (state === "error") showError(ERRORS[detail] ?? `Speech error: ${detail}`);
      },
    });
    renderGames();
    home();
    return;
  }
  $("setup-btn").hidden = true;
  if (status === "old-browser") $("setup-msg").textContent = `This stand needs Google Chrome ${MIN_CHROME} or newer.`;
  else if (status === "unavailable") $("setup-msg").textContent = `Chrome cannot run its ${cfg.lang} speech model on this computer.`;
  else {
    $("setup-msg").textContent = `The ${cfg.lang} speech model is not on this computer yet.`;
    $("setup-btn").hidden = false;
    $("setup-btn").onclick = async () => {
      $("setup-msg").textContent = "Downloading... keep this tab open.";
      const ok = await installLocal(cfg.lang).catch(() => false);
      if (ok) location.reload();
      else $("setup-msg").textContent = "Download failed. Check the network and try again.";
    };
  }
  show("setup");
}
// Click fallback: the on-screen keys work with a mouse or touchpad too. They never take focus,
// so the physical keys keep going to the page (no double send from a focused button).
for (const b of document.querySelectorAll(".keys button")) b.addEventListener("mousedown", (e) => e.preventDefault());
const talkBtn = $("k-talk");
talkBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  talkBtn.setPointerCapture(e.pointerId); // keep the hold even if the pointer drifts off the key
  pressed(true);
  talker?.hold();
});
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"])
  talkBtn.addEventListener(ev, () => {
    pressed(false);
    talker?.release();
  });
$("k-send").onclick = () => send();
$("k-clear").onclick = () => escape();

function pressed(on) {
  document.body.classList.toggle("holding", on);
}

function escape() {
  if (talker.text()) {
    talker.clear();
    $("error").hidden = true;
  } else if (!noPicker()) home();
}

addEventListener("keydown", (e) => {
  const screen = document.body.dataset.screen;
  if (screen === "sent") {
    // SPACE: the same visitor wants to say more about the same game; any other key: next visitor
    clearTimeout(sentTimer);
    if (e.code === "Space") {
      e.preventDefault();
      ask(game);
      if (!e.repeat) talker.hold();
    } else home();
    return;
  }
  if (screen === "pick") {
    const g = cfg.games[Number(e.key) - 1];
    if (g) ask(g);
    return;
  }
  if (screen !== "ask") return;
  if (e.code === "Space") {
    e.preventDefault();
    pressed(true);
    if (!e.repeat) talker.hold();
  } else if (e.key === "Enter") {
    e.preventDefault();
    send();
  } else if (e.key === "Escape") {
    escape();
  }
});

addEventListener("keyup", (e) => {
  if (e.code === "Space" && document.body.dataset.screen === "ask") {
    e.preventDefault();
    pressed(false);
    talker.release();
  }
});

// A window that loses focus or is hidden never sees the key-up: count the key as released.
const loseWindow = () => {
  pressed(false);
  talker?.release();
};
addEventListener("blur", loseWindow);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) loseWindow();
});

// The setup page can change the config while this page is open: reload to it, but only when
// nobody is mid-answer (no words on screen, key not held), so a visitor never loses a draft.
const loaded = JSON.stringify(cfg);
setInterval(async () => {
  const now = await fetch("/api/config").then((r) => r.text(), () => null);
  if (now === null || now === loaded) return;
  if (document.body.classList.contains("holding") || talker?.text() || talker?.busy()) return;
  location.reload();
}, 5000);

boot();

// Stays JavaScript: Chrome loads the kiosk directly from disk, with no build step.
import { MIN_CHROME, createTalker, installLocal, localStatus } from "./speech.js";

const IDLE_MS = 60_000; // a forgotten draft is saved (marked unsent) and the stand resets
const SENT_MS = 2_500;

const $ = (id) => document.getElementById(id);
const cfg = await (await fetch("/api/config")).json();
let card = null;
let idleTimer = 0;
let talker = null;
let sentTimer = 0;
let sending = false; // a send or the idle unsent save is in flight: no overlapping save
let saveFailed = false; // a failed save needs an explicit ENTER; idle must not retry it
let spaceBlocked = false; // SPACE pressed during a save stays ignored until key-up
// ?card=<id> or ?card=<1-based index> pins the stand to one card: no picker, no thanks screen.
const pinned = (() => {
  const want = new URLSearchParams(location.search).get("card");
  if (!want) return null;
  return cfg.cards.find((c) => c.id === want) ?? cfg.cards[Number(want) - 1] ?? null;
})();
const PLACEHOLDER = "anything goes -- a wish, a gripe, a weird idea";

$("title").textContent = cfg.title;

function show(id) {
  for (const s of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".screen"))) s.hidden = s.id !== id;
  document.body.dataset.screen = id;
  if (id === "pick") fitCards();
  if (id === "ask") fitQuestion();
}

function setAccent(color) {
  document.documentElement.style.setProperty("--accent", color ?? "#2b3a2c");
}

/** Largest font size, from max down to min (px), at which ok() holds; one size for every card. */
function fit(set, ok, max, min) {
  let lo = min,
    hi = max;
  set(hi);
  if (ok()) return;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    set(mid);
    if (ok()) lo = mid;
    else hi = mid;
  }
  set(lo);
}

/** The name (inner span) fits inside its track (outer span). */
const fits = (box) => {
  const name = /** @type {HTMLElement} */ (box.firstElementChild);
  return name.offsetHeight <= box.clientHeight && name.scrollWidth <= box.clientWidth;
};

function fitCards() {
  const box = $("cards");
  if (box.offsetParent === null) return;
  const set = (px) => box.style.setProperty("--fit", px + "px");
  // Extreme names shrink to a 1px floor instead of being cut at a viewport-dependent floor.
  fit(set, () => [...box.querySelectorAll(".card > span")].every(fits), innerWidth * 0.034, 1);
}

// A long question shrinks so the answer and the keys keep their room: at most a third of the screen.
function fitQuestion() {
  const q = $("question");
  if (q.offsetParent === null) return;
  const set = (px) => document.documentElement.style.setProperty("--q", px + "px");
  q.style.transition = "none"; // measure the final size, not a frame of the transition
  fit(set, () => q.scrollHeight <= innerHeight / 3 && q.scrollWidth <= q.clientWidth + 1, innerWidth * 0.05, innerWidth * 0.012);
  q.offsetHeight;
  q.style.transition = "";
}
addEventListener("resize", () => {
  fitCards();
  fitQuestion();
});

function renderCards() {
  const n = cfg.cards.length;
  $("cards").style.setProperty("--cols", String(Math.min(n, 4)));
  $("cards").style.setProperty("--rows", String(Math.ceil(n / 4)));
  $("cards").replaceChildren(
    ...cfg.cards.map((g, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "card";
      b.style.setProperty("--c", g.color);
      b.innerHTML = `<kbd></kbd><span><span></span></span>`;
      b.querySelector("kbd").textContent = String(i + 1);
      b.querySelector("span span").textContent = g.name;
      b.onclick = () => ask(g);
      return b;
    }),
  );
}

function home() {
  if (sending) return;
  saveFailed = false;
  talker?.clear();
  card = null;
  setAccent(null);
  if (pinned) return ask(pinned);
  if (cfg.cards.length === 1) return ask(cfg.cards[0]);
  show("pick");
}

function ask(c) {
  if (sending) return;
  saveFailed = false;
  card = c;
  setAccent(c.color);
  $("card-name").textContent = c.name;
  $("question").textContent = c.question;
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
  if (document.body.dataset.screen !== "ask" || sending || saveFailed) return;
  idleTimer = setTimeout(async () => {
    if (saveFailed) return;
    if (talker?.busy()) return poke();
    if (sending) return poke(); // a send is in flight: the idle save must not overlap it
    const text = talker?.text() ?? "";
    const c = card;
    if (text) {
      sending = true;
      try {
        await save(text, true, c);
      } catch (err) {
        // Keep the draft for an explicit ENTER; the server may already have appended it.
        saveFailed = true;
        clearTimeout(idleTimer);
        showError(`Could not save (${err.message}). Please tell the person at the booth.`);
        return;
      } finally {
        sending = false;
      }
    }
    if (card !== c || document.body.dataset.screen !== "ask" || talker?.busy()) return;
    if (noPicker()) ask(card);
    else home();
  }, IDLE_MS);
}

async function save(text, unsent = false, forCard = card) {
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // question: the server keeps the answer with what this kiosk showed, even if the setup
    // page has changed the config since this page loaded
    body: JSON.stringify({ card: forCard.id, question: forCard.question, text, unsent }),
  });
  if (!res.ok) {
    let message = res.statusText ? `${res.status} ${res.statusText}` : `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body && typeof body.error === "string") message = body.error;
    } catch {
      // A non-JSON error body (a proxy or crash page): the status is the useful message.
    }
    throw new Error(message);
  }
}

async function send() {
  if (sending) return; // one send (or idle save) at a time: rapid ENTER cannot post twice
  if (!talker || talker.holding() || !card) return;
  sending = true;
  const c = card; // capture the card: navigation while awaiting must not save to another or no card
  try {
    await talker.settled(); // let the last words land
    if (card !== c || talker.holding() || document.body.dataset.screen !== "ask") return;
    const text = talker?.text().trim() ?? "";
    if (!text) {
      $("bar").classList.remove("nudge");
      void $("bar").offsetWidth;
      $("bar").classList.add("nudge");
      return;
    }
    saveFailed = false;
    try {
      await save(text, false, c);
    } catch (err) {
      saveFailed = true;
      clearTimeout(idleTimer);
      showError(`Could not save (${err.message}). Please tell the person at the booth.`);
      return;
    }
    $("error").hidden = true;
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
  } finally {
    sending = false;
  }
}

const noPicker = () => Boolean(pinned) || cfg.cards.length < 2;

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
      hints: cfg.cards.flatMap((c) => c.hints),
      debug: window.__debug ?? null, // set before the page loads to get the recognizer's event log
      onText: render,
      onState(state, detail) {
        document.body.dataset.mic = state;
        if (state === "error") showError(ERRORS[detail] ?? `Speech error: ${detail}`);
      },
    });
    renderCards();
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
  if (sending || spaceBlocked) return;
  talkBtn.setPointerCapture(e.pointerId); // keep the hold even if the pointer drifts off the key
  pressed(true);
  talker?.hold();
});
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"])
  talkBtn.addEventListener(ev, () => {
    spaceBlocked = false; // a pointer hold has no SPACE key-up to rearm the key
    pressed(false);
    talker?.release();
  });
$("k-send").onclick = () => send();
$("k-clear").onclick = () => escape();

function pressed(on) {
  document.body.classList.toggle("holding", on);
}

function escape() {
  if (sending || !talker) return;
  saveFailed = false;
  const held = talker.holding() || document.body.classList.contains("holding");
  const hadText = Boolean(talker.text());
  if (held) spaceBlocked = true; // key repeat cannot resurrect the cleared hold before key-up
  pressed(false);
  talker.clear();
  document.body.dataset.mic = "idle";
  if (hadText) $("error").hidden = true;
  else if (!noPicker()) home();
}

addEventListener("keydown", (e) => {
  const screen = document.body.dataset.screen;
  if (screen === "sent") {
    // SPACE: the same visitor wants to say more about the same card; any other key: next visitor
    if (e.code === "Space" && (sending || spaceBlocked)) {
      e.preventDefault();
      spaceBlocked = true;
      return;
    }
    clearTimeout(sentTimer);
    if (e.code === "Space") {
      e.preventDefault();
      ask(card);
      pressed(true);
      if (!e.repeat) talker.hold();
    } else home();
    return;
  }
  if (screen === "pick") {
    const c = cfg.cards[Number(e.key) - 1];
    if (c) ask(c);
    return;
  }
  if (screen !== "ask") return;
  if (e.code === "Space") {
    e.preventDefault();
    if (sending || spaceBlocked) {
      spaceBlocked = true;
      return;
    }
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
  if (e.code !== "Space") return;
  spaceBlocked = false;
  if (document.body.dataset.screen === "ask") {
    e.preventDefault();
    pressed(false);
    talker.release();
  }
});

// A window that loses focus or is hidden never sees the key-up: count the key as released.
const loseWindow = () => {
  spaceBlocked = false;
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
  const now = await fetch("/api/config").then(
    (r) => r.text(),
    () => null,
  );
  if (now === null || now === loaded) return;
  if (document.body.classList.contains("holding") || talker?.text() || talker?.busy()) return;
  location.reload();
}, 5000);

boot();

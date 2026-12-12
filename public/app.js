import { createTalker, hasCloud, installLocal, localStatus, pickedMicTrack, supported } from "./speech.js";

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
  talker?.close();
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
  talker?.open();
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
    body: JSON.stringify({ game: game?.id ?? null, text, unsent }),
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
  show("sent"); // the session stays warm: SPACE here goes straight back to the same question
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
  network: "Speech service unreachable. Please tell the person at the booth.",
  "language-not-supported": "Speech model missing. Please tell the person at the booth.",
};

// The mic picked on the self-test (booth.mic) is fetched again when devices change or its track
// ends. A hold in progress, or its last words still landing, keeps the old track and the next
// session gets the new one; an idle warm session moves at once.
let refreshing = false;
async function refreshMic() {
  if (!talker || refreshing) return;
  refreshing = true;
  try {
    const fresh = await pickedMicTrack();
    fresh?.addEventListener("ended", refreshMic);
    if (talker.busy()) talker.mic(fresh);
    else {
      talker.close();
      talker.mic(fresh);
      if (document.body.dataset.screen === "ask") talker.open();
    }
  } finally {
    refreshing = false;
  }
}
navigator.mediaDevices?.addEventListener("devicechange", refreshMic);

async function boot() {
  if (!supported) {
    $("setup-msg").textContent = "This browser has no speech recognition. Use Firefox 160+ or Google Chrome.";
    $("setup-btn").hidden = true;
    return show("setup");
  }
  const status = await localStatus(cfg.lang);
  if (status === "downloadable" || status === "downloading") {
    $("setup-msg").textContent = `The ${cfg.lang} speech model is not on this laptop yet.`;
    $("setup-btn").onclick = async () => {
      $("setup-msg").textContent = "Downloading... keep this tab open.";
      const ok = await installLocal(cfg.lang);
      if (ok) location.reload();
      else $("setup-msg").textContent = "Download failed. Check the network and try again.";
    };
    return show("setup");
  }
  if (status === "unavailable" && !hasCloud) {
    // Firefox only recognises on-device: with no usable model there is nothing to fall back to
    $("setup-msg").textContent = "Speech recognition is unavailable in this browser. Turn it on in about:config (browser.ai.control.speechRecognition), then reload this page.";
    $("setup-btn").hidden = true;
    return show("setup");
  }
  const local = status === "available";
  // One word on the stand says where speech is recognised: "local" on this laptop (the default
  // in both browsers) or "cloud", when the local model can't be used and Chrome's cloud
  // recognizer is all that's left. The results page in this browser shows the same word.
  const mode = local ? "local" : "cloud";
  $("mode").textContent = mode;
  document.body.dataset.mode = mode;
  localStorage.setItem("booth.mode", mode);
  const mic = await pickedMicTrack();
  mic?.addEventListener("ended", refreshMic); // the picked mic was unplugged
  // Test switch (scripts/ptt-check.ts): ?warm=0|1 overrides the browser's default session mode
  const warmFlag = new URLSearchParams(location.search).get("warm");
  talker = createTalker({
    track: mic,
    lang: cfg.lang,
    local,
    hints: cfg.games.flatMap((g) => g.hints),
    debug: window.__debug ?? null, // set before the page loads to get the recognizer's event log
    opts: { warm: warmFlag === null ? undefined : warmFlag === "1" },
    onText: render,
    onState(state, detail) {
      document.body.dataset.mic = state;
      if (state === "error") showError(ERRORS[detail] ?? `Speech error: ${detail}`);
    },
  });
  renderGames();
  home();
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

// Only one recognition session per browser: a window gives the mic up when it loses focus,
// so two pinned windows side by side work.
const loseWindow = () => {
  pressed(false);
  talker?.release();
  talker?.close();
};
addEventListener("blur", loseWindow);
// A hidden page does not always blur (minimised, occluded): the key released there still counts
// as released. The session stays closed until the window is focused again.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) loseWindow();
});
addEventListener("focus", () => {
  if (document.body.dataset.screen === "ask") talker?.open();
});

boot();

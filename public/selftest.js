// Stays JavaScript: Chrome loads the self-test page directly from disk, with no build step.
// Self-test page logic (selftest.html).
import { MIN_CHROME, chromeVersion, createTalker, installLocal, localStatus } from "./speech.js";
const $ = (id) => document.getElementById(id);
const log = (m) => {
  $("log").textContent = new Date().toLocaleTimeString() + "  " + m + "\n" + $("log").textContent;
};
const cfg = await (await fetch("/api/config")).json();
$("ua").textContent = navigator.userAgent;
const ver = chromeVersion();
$("api").textContent = ver >= MIN_CHROME ? "Google Chrome " + ver + " (OK)" : "NO -- needs Google Chrome " + MIN_CHROME + "+" + (ver ? ", this is " + ver : "");
const status = await localStatus(cfg.lang);
$("model").textContent = cfg.lang + ": " + status;
if (status === "downloadable" || status === "downloading") {
  $("setup-btn").hidden = false;
  $("setup-btn").onclick = async () => {
    log("installing...");
    try {
      const ok = await installLocal(cfg.lang);
      log("install -> " + ok);
      if (ok) location.reload();
    } catch (err) {
      log("install -> " + (err instanceof Error ? err.message : String(err)));
    }
  };
}
let releasedAt = 0;
const talker =
  status === "available" &&
  createTalker({
    lang: cfg.lang,
    hints: cfg.cards.flatMap((c) => c.hints),
    debug: (m) => log("ev " + m),
    onText(said, live) {
      $("said").textContent = said;
      $("live").textContent = live;
    },
    onState(s, d) {
      $("mic").textContent = s + (d ? " (" + d + ")" : "");
      log("state " + s + (d ? " " + d : ""));
      if (s === "idle" && releasedAt) {
        $("lag").textContent = (performance.now() - releasedAt).toFixed(0) + " ms";
        releasedAt = 0;
      }
    },
  });
// --- a known sentence fed straight into recognition, to separate model problems from mic problems
const EXPECTED = "I tried to make the seal jump off the poster and swim across the room";
$("exp").textContent = EXPECTED;
const words = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z' ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
$("sample-btn").onclick = async () => {
  try {
    const SRc = window.SpeechRecognition;
    const ctx = new AudioContext();
    const audio = await ctx.decodeAudioData(await (await fetch("sample.wav")).arrayBuffer());
    const dest = ctx.createMediaStreamDestination();
    const src = ctx.createBufferSource();
    src.buffer = audio;
    src.connect(dest);
    const r = new SRc();
    r.lang = cfg.lang;
    r.continuous = true;
    r.interimResults = true;
    r.processLocally = true;
    let text = "";
    let firstAt = 0;
    let t0 = 0;
    r.onresult = (e) => {
      if (!firstAt) firstAt = performance.now() - t0;
      text = Array.from(e.results, (x) => x[0].transcript).join(" ");
      $("heard").textContent = text;
    };
    r.onerror = (e) => log("sample error " + e.error);
    const ended = new Promise((res) => (r.onend = res));
    r.onstart = () => {
      $("heard").textContent = "warming up...";
      setTimeout(() => {
        t0 = performance.now();
        src.start();
        log("sample playing");
      }, 1000);
    };
    src.onended = () => setTimeout(() => r.stop(), 2000);
    try {
      r.start(dest.stream.getAudioTracks()[0]);
    } catch (err) {
      $("heard").textContent = "this browser can't take a recorded input (" + err.name + "); use step 3";
      $("score").className = "fail";
      $("score").textContent = "fail";
      return;
    }
    await ended;
    const want = words(EXPECTED);
    const got = new Set(words(text));
    const hit = want.filter((w) => got.has(w)).length;
    const pct = Math.round((hit / want.length) * 100);
    $("score").className = pct >= 70 ? "pass" : "fail";
    $("score").textContent = pct + "% of words" + (firstAt ? ", first text " + (firstAt / 1000).toFixed(1) + " s after audio" : ", no text at all");
    log("sample score " + pct + "%");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    $("heard").textContent = "sample failed: " + message;
    $("score").className = "fail";
    $("score").textContent = "fail";
    log("sample failed " + message);
  }
};

addEventListener("keydown", (e) => {
  if (!talker) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) talker.hold();
  }
  if (e.key === "Escape") talker.clear();
});
addEventListener("keyup", (e) => {
  if (talker && e.code === "Space") {
    releasedAt = performance.now();
    talker.release();
  }
});
const loseWindow = () => {
  if (!talker) return;
  releasedAt = performance.now();
  talker.release();
};
addEventListener("blur", loseWindow);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) loseWindow();
});

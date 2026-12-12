// Self-test page logic (selftest.html).
import { MIN_CHROME, chromeVersion, createTalker, installLocal, localStatus, pickedMicTrack } from "./speech.js";
const $ = (id) => document.getElementById(id);
const log = (m) => { $("log").textContent = new Date().toLocaleTimeString() + "  " + m + "\n" + $("log").textContent; };
const cfg = await (await fetch("/api/config")).json();
$("ua").textContent = navigator.userAgent;
const ver = chromeVersion();
$("api").textContent = ver >= MIN_CHROME ? "Google Chrome " + ver + " (OK)" : "NO -- needs Google Chrome " + MIN_CHROME + "+" + (ver ? ", this is " + ver : "");
const status = await localStatus(cfg.lang);
$("model").textContent = cfg.lang + ": " + status;
if (status === "downloadable" || status === "downloading") {
  $("setup-btn").hidden = false;
  $("setup-btn").onclick = async () => { log("installing..."); log("install -> " + await installLocal(cfg.lang)); location.reload(); };
}
let releasedAt = 0;
const micTrack = await pickedMicTrack();
const talker = status === "available" && createTalker({
  track: micTrack,
  lang: cfg.lang,
  hints: cfg.games.flatMap((g) => g.hints),
  debug: (m) => log("ev " + m),
  onText(said, live) { $("said").textContent = said; $("live").textContent = live; },
  onState(s, d) {
    $("mic").textContent = s + (d ? " (" + d + ")" : "");
    log("state " + s + (d ? " " + d : ""));
    if (s === "idle" && releasedAt) { $("lag").textContent = (performance.now() - releasedAt).toFixed(0) + " ms"; releasedAt = 0; }
  },
});
// --- 1. mic level: the same default device speech recognition uses
(async () => {
  try {
    const track = micTrack ?? (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0];
    const stream = new MediaStream([track]);
    // device picker: the booth page uses the same choice (saved in this browser)
    const pick = /** @type {HTMLSelectElement} */ ($("dev-pick"));
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
    const saved = localStorage.getItem("booth.mic") ?? "";
    pick.replaceChildren(new Option("browser default", ""), ...devs.map((d) => new Option(d.label || d.deviceId.slice(0, 8), d.deviceId)));
    pick.value = devs.some((d) => d.deviceId === saved) ? saved : "";
    pick.onchange = () => {
      if (pick.value) localStorage.setItem("booth.mic", pick.value);
      else localStorage.removeItem("booth.mic");
      location.reload();
    };
    $("dev").textContent = track.label || "(unnamed)";
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    const tick = () => {
      an.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
      const db = 20 * Math.log10(rms + 1e-9); // -60 dB silence .. 0 dB full scale
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      $("lvl").style.width = pct + "%";
      peak = Math.max(peak * 0.995, pct);
      $("micv").textContent = peak > 50 ? "mic OK (peak " + peak.toFixed(0) + "%)" : peak > 15 ? "quiet: move closer or raise the input volume" : "no signal: wrong device or muted?";
      requestAnimationFrame(tick);
    };
    tick();
  } catch (err) {
    $("dev").textContent = "blocked: " + err.name;
    $("micv").textContent = "allow the microphone for this site";
  }
})();

// --- 2. a known sentence fed straight into recognition, to separate model problems from mic problems
const EXPECTED = "I tried to make the seal jump off the poster and swim across the room";
$("exp").textContent = EXPECTED;
const words = (s) => s.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
$("sample-btn").onclick = async () => {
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
    setTimeout(() => { t0 = performance.now(); src.start(); log("sample playing"); }, 1000);
  };
  src.onended = () => setTimeout(() => r.stop(), 2000);
  try {
    r.start(dest.stream.getAudioTracks()[0]);
  } catch (err) {
    $("heard").textContent = "this browser can't take a recorded input (" + err.name + "); use step 3";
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
};

addEventListener("keydown", (e) => {
  if (!talker) return;
  if (e.code === "Space") { e.preventDefault(); if (!e.repeat) talker.hold(); }
  if (e.key === "Escape") talker.clear();
});
addEventListener("keyup", (e) => {
  if (talker && e.code === "Space") { releasedAt = performance.now(); talker.release(); }
});

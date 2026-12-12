// Firefox on-device speech test for any language: ?lang=ja-JP (default zh-CN). Dev only, not
// part of the stand (docs/firefox.md). Patterns from tag firefox-cloud-2026-12-12 (public/speech.js):
// install() needs a user click; processLocally = true; one session per hold;
// release calls stop() because Firefox withholds the last word until the stream ends;
// a stray trailing "I" may appear after stop() (logged, not filtered here).
const $ = (id) => document.getElementById(id);
const LANG = new URLSearchParams(location.search).get("lang") || "zh-CN";
document.title = `Firefox on-device speech: ${LANG}`;
$("lang").textContent = LANG;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const log = (m) => {
  $("log").textContent = new Date().toISOString().slice(11, 23) + "  " + m + "\n" + $("log").textContent;
};

// Sentences to read aloud, per language; add one when testing a new language.
const SAMPLES = { "zh-CN": [
  ["\u8fd9\u4e2a\u6e38\u620f\u5f88\u597d\u73a9", "zhe ge you xi hen hao wan"],
  ["\u97f3\u4e50\u6709\u70b9\u592a\u5435\u4e86", "yin yue you dian tai chao le"],
  ["\u7b2c\u4e8c\u5173\u592a\u96be\u4e86\uff0c\u6211\u8df3\u4e0d\u8fc7\u53bb", "di er guan tai nan le, wo tiao bu guo qu"],
], "en-US": [
  ["The jump felt great on the second level", ""],
  ["The music was a bit too loud", ""],
] }[LANG] ?? [];
$("samples").replaceChildren(...SAMPLES.map(([zh, py]) => {
  const li = document.createElement("li");
  li.textContent = py ? zh + "  (" + py + ")" : zh;
  return li;
}));
$("ua").textContent = navigator.userAgent;

async function check() {
  let s;
  if (!SR) s = "no SpeechRecognition API";
  else if (typeof SR.available !== "function") s = "no available() (cloud only)";
  else {
    try {
      s = await SR.available({ langs: [LANG], processLocally: true });
    } catch (err) {
      s = "error: " + err;
    }
  }
  $("status").textContent = s;
  log("available -> " + s);
  return s;
}

$("install").onclick = async () => {
  if (!SR || typeof SR.install !== "function") {
    $("installResult").textContent = "no install()";
    return;
  }
  $("installResult").textContent = "installing (English ~140 MB, other languages ~785 MB)...";
  log("install start");
  try {
    const ok = await SR.install({ langs: [LANG], processLocally: true });
    $("installResult").textContent = "install -> " + ok;
    log("install -> " + ok);
  } catch (err) {
    $("installResult").textContent = "install error: " + err;
    log("install error " + err);
  }
  await check();
};

let finalText = "";
/** @type {any} */
let rec = null;
let holding = false;

function startSession() {
  const r = new SR();
  r.lang = LANG;
  r.processLocally = true;
  r.interimResults = true;
  r.continuous = true;
  r.onstart = () => log("start");
  r.onresult = (e) => {
    let fin = "";
    let interim = "";
    for (const x of e.results) (x.isFinal ? (fin += x[0].transcript) : (interim += x[0].transcript));
    const x = e.results[e.resultIndex];
    log("result " + e.resultIndex + "/" + e.results.length + " " + (x?.isFinal ? "final" : "interim") + ' "' + x?.[0]?.transcript + '"');
    r.fin = fin;
    r.interim = interim;
    $("final").textContent = finalText + fin;
    $("interim").textContent = interim;
  };
  r.onerror = (e) => log("error " + e.error + (e.message ? " " + e.message : ""));
  r.onend = () => {
    log("end");
    // Commit what the session heard, interim included: the last words only arrive at stop().
    finalText += (r.fin || "") + (r.interim || "");
    $("final").textContent = finalText;
    $("interim").textContent = "";
    if (rec === r) rec = null;
  };
  try {
    r.start();
    rec = r;
  } catch (err) {
    log("start threw " + err);
  }
}

function hold() {
  if (holding || !SR) return;
  holding = true;
  $("talk").classList.add("on");
  rec?.abort(); // one session per hold
  startSession();
}
function release() {
  if (!holding) return;
  holding = false;
  $("talk").classList.remove("on");
  rec?.stop();
}

const talk = $("talk");
talk.addEventListener("pointerdown", (e) => {
  talk.setPointerCapture(e.pointerId);
  hold();
});
talk.addEventListener("pointerup", release);
talk.addEventListener("pointercancel", release);
addEventListener("keydown", (e) => {
  if (e.code !== "Space") return;
  e.preventDefault();
  if (!e.repeat) hold();
});
addEventListener("keyup", (e) => {
  if (e.code === "Space") release();
});
addEventListener("blur", release);

$("clear").onclick = () => {
  finalText = "";
  $("final").textContent = "";
  $("interim").textContent = "";
  $("log").textContent = "";
};

check();

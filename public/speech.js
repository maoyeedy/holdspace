// Push-to-talk wrapper around the Web Speech API (Firefox 160+, Google Chrome).
// hold() starts capturing, release() stops; onText(committed, live) fires on every change.
//
// Two modes:
// - per-hold (cloud, Chrome without a local model): one recognition session per key press,
//   so audio only leaves the laptop while the key is down.
// - warm (Firefox on-device): one session stays open while the question is on screen and SPACE
//   only gates which results are kept. Its benefit is unmeasured: a session per hold kept every
//   word with the same first-text latency (scripts/ptt-check.ts, PTT_WARM=0, 2026-12-12). It
//   stays the default until a voice test with ?warm=0 (CLAUDE.md, Testing).

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
// Release calls stop(): Firefox's model withholds an utterance's last word until the next word
// or the end of the stream proves it complete (Mozilla D324701), and stop() ends the stream.
// onend then commits and reopens the warm session; Firefox keeps the model process warm 5 s.
const FLUSH_MAX_MS = 3000;

export const supported = Boolean(SR);
// Warm sessions only pay off in Firefox, which reloads its model at every start(). Chrome's
// on-device session hears everything said while open and finalizes it late, so talk before the
// key landed in the answer: Chrome opens a session per hold instead.
const FIREFOX = /\bFirefox\//.test(navigator.userAgent);
/** This browser can also recognise in the cloud. Firefox can't (on-device only), so a model it
 * can't use leaves it nothing: the kiosk shows the setup screen instead of a fallback. */
export const hasCloud = !FIREFOX;
// After an error (mic gone or blocked, service offline) a session is retried with a wait that
// doubles each time; after RETRY_MAX retries it stays closed until the next key-down.
const RETRY_BASE_MS = 500;
const RETRY_MAX = 3;
let shapeLogged = false; // debug: the result objects' shape is logged once per page
const own = (o) => Object.getOwnPropertyNames(Object.getPrototypeOf(o) ?? {}).filter((n) => n !== "constructor").join(",");

/** "available" | "downloadable" | "downloading" | "unavailable" | "no-api" | "cloud-only" */
export async function localStatus(lang) {
  if (!SR) return "no-api";
  if (typeof SR.available !== "function") return "cloud-only";
  try {
    return await SR.available({ langs: [lang], processLocally: true });
  } catch {
    return "unavailable";
  }
}

export async function installLocal(lang) {
  if (!SR || typeof SR.install !== "function") return false;
  return SR.install({ langs: [lang], processLocally: true });
}

// Firefox can flush a stray "I" at the end of a stream; drop a lone trailing "I".
const dropStrayI = (s) => s.replace(/(^|\s)I\.?$/, "").trim();
/** The microphone picked on the self-test page (saved per browser), as a live track; null -> browser default. */
export async function pickedMicTrack() {
  const id = localStorage.getItem("booth.mic");
  if (!id || !navigator.mediaDevices) return null;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id } } });
    return s.getAudioTracks()[0];
  } catch {
    return null; // device gone: fall back to the default mic
  }
}

const join = (...parts) => parts.map((p) => (p ?? "").trim()).filter(Boolean).join(" ");

/** @typedef {{ warm?: boolean, continuous?: boolean, interim?: boolean, local?: boolean, phrases?: boolean }} TalkerOpts */

/** @param {{ lang: string, local: boolean, hints?: string[], onText: Function, onState: Function, debug?: Function | null, opts?: TalkerOpts, track?: MediaStreamTrack | null }} args */
export function createTalker({ lang, local, hints = [], onText, onState, debug = null, opts = {}, track = null }) {
  const warm = local && (opts.warm ?? FIREFOX);
  /** @type {SpeechRecognition | null} */
  let rec = null;
  let open = false; // warm: session wanted while the question is on screen
  let holding = false;
  let capturing = false; // results are being kept (holding, plus the tail after release)
  let committed = "";
  let from = 0; // first result index of the current capture
  let skip = 0; // words at the start of results[from..] already used by an earlier capture
  // (Firefox keeps the whole session in one growing non-final result)
  let results = []; // latest event.results of the session, as [text, isFinal]
  let waiters = [];
  let fence = false; // warm: the session is being flushed at key-down; its words are not the visitor's
  let failures = 0; // sessions in a row that ended with an error
  let retryTimer = 0;
  /** @type {MediaStreamTrack | null} */ let retired = null; // replaced while a session still used it
  const settle = () => waiters.splice(0).forEach((f) => f());

const words = (s) => s.split(/\s+/).filter(Boolean);
  const captured = () => words(join(...results.slice(from).map(([t]) => t))).slice(skip).join(" ");
  // mark everything heard so far as used; an unfinished result may keep growing, so remember its words
  const consume = () => {
    const i = results.findIndex(([, fin]) => !fin);
    from = i < 0 ? results.length : i;
    skip = words(join(...results.slice(from).map(([t]) => t))).length;
  };
  const emit = () => onText(committed, capturing ? captured() : "");

  function make() {
    const r = new SR();
    let errored = false; // this session ended after an error, not a clean end (silence, our own abort)
    r.lang = lang;
    r.continuous = opts.continuous ?? true;
    r.interimResults = opts.interim ?? true;
    if (local && opts.local !== false) r.processLocally = true;
    // Phrases only on-device: Chrome's cloud recognizer fails the session with phrases-not-supported.
    if (local && opts.phrases !== false && hints.length && typeof SpeechRecognitionPhrase === "function") {
      try {
        r.phrases = hints.map((h) => new SpeechRecognitionPhrase(h, 3.0));
      } catch {}
    }
    if (debug) {
      for (const ev of ["start", "audiostart", "soundstart", "speechstart", "speechend", "soundend", "audioend", "nomatch", "end"])
        r.addEventListener(ev, () => debug(ev));
      r.addEventListener("error", (e) => debug("error " + e.error + (e.message ? " " + e.message : "")));
      r.addEventListener("result", (e) => {
        const x = e.results[e.resultIndex];
        const alt = x?.[0];
        // Chrome 153+ can time a result on the session's audio timeline (speechStartTime /
        // speechEndTime); which object carries them is what the shape line tells
        const src = [x, alt].find((o) => o && typeof o.speechStartTime === "number");
        if (!shapeLogged) {
          shapeLogged = true;
          debug("shape result: " + own(x) + " | alternative: " + own(alt));
        }
        debug(
          `result ${e.resultIndex}/${e.results.length} ${x?.isFinal ? "final" : "interim"} "${alt?.transcript}"` +
            (src ? ` start ${src.speechStartTime} end ${src.speechEndTime}` : ""),
        );
      });
    }
    r.onstart = () => onState(warm && !holding ? "ready" : "listening");
    r.onresult = (e) => {
      results = Array.from(e.results, (x) => [x[0].transcript, x.isFinal]);
      if (capturing && !fence) emit();
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      errored = true;
      onState("error", e.error);
    };
    r.onend = () => {
      rec = null;
      retired?.stop();
      retired = null;
      if (fence) {
        fence = false; // flushed talk from before the key: dropped
        if (!holding) {
          capturing = false;
          settle();
        }
      } else if (capturing) {
        committed = join(committed, holding ? captured() : dropStrayI(captured()));
        capturing = holding;
        if (!capturing) settle();
      }
      results = [];
      from = 0;
      skip = 0;
      emit();
      failures = errored ? failures + 1 : 0;
      if (failures > RETRY_MAX) {
        failures = 0; // tried enough: the next key-down starts over
        onState("idle");
        settle();
      } else if (failures) retryTimer = setTimeout(restart, RETRY_BASE_MS * 2 ** (failures - 1));
      else restart();
    };
    return r;
  }

  function restart() {
    retryTimer = 0;
    if (holding || (warm && open)) start();
    else {
      onState("idle");
      settle();
    }
  }

  function start() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    results = [];
    from = 0;
    skip = 0;
    rec = make();
    try {
      if (track && track.readyState === "live") rec.start(track); // the mic picked on the self-test page
      else rec.start();
      onState(warm && !holding ? "warming" : "starting");
    } catch (err) {
      rec = null;
      onState("error", String(err));
    }
  }

  function endCapture() {
    if (!capturing || holding) return;
    committed = join(committed, dropStrayI(captured()));
    capturing = false;
    consume();
    emit();
    settle();
  }

  return {
    /** warm mode: open the session while a question is on screen */
    open() {
      open = true;
      if (warm && !rec) start();
    },
    close() {
      open = false;
      clearTimeout(retryTimer); // a retry waiting for the warm session has nothing left to reopen
      retryTimer = 0;
      if (warm && !holding) rec?.abort();
    },
    hold() {
      if (holding) return;
      holding = true;
      clearTimeout(retryTimer); // the visitor is asking now: a waiting retry starts at once
      retryTimer = 0;
      if (!capturing) {
        capturing = true;
        consume(); // talk before the key never counts, even a phrase still in progress
        // Firefox withholds a phrase's last word until more audio comes (D324701): end the
        // session so that word flushes into the old session instead of the held one
        if (warm && rec && results.some(([t, fin]) => !fin && t.trim())) {
          fence = true;
          rec.stop();
        }
      }
      onState("listening");
      if (!rec) start();
    },
    release() {
      if (!holding) return;
      holding = false;
      onState(warm ? "ready" : "finishing");
      if (rec) rec.stop(); // flushes the withheld last words; onend commits them
      else endCapture();
    },
    clear() {
      holding = false;
      capturing = false;
      committed = "";
      consume();
      if (!warm) {
        rec?.abort();
        rec = null;
      }
      emit();
      settle();
    },
    /** The microphone for the next session. A session in progress keeps its track until it ends. */
    mic(t) {
      if (t === track) return;
      if (rec) retired = track;
      else track?.stop();
      track = t;
    },
    /** resolves once the last words are in (or after maxMs) */
    settled(maxMs = FLUSH_MAX_MS) {
      if (!capturing && (warm || !rec)) return Promise.resolve();
      return new Promise((r) => {
        waiters.push(r);
        setTimeout(r, maxMs);
      });
    },
    text: () => join(committed, capturing ? captured() : ""),
    holding: () => holding,
    busy: () => holding || capturing,
    warm,
  };
}

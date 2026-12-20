// Stays JavaScript: Chrome loads this file directly from disk, with no build step.
// Push-to-talk on Google Chrome's on-device Web Speech recognizer.
// hold() opens a session, release() calls stop(); onend commits the session's words.
// onText(committed, live) fires on every change.
// One session per hold: an open on-device session hears everything said near the laptop, so a
// session kept open between holds would put talk from before the key into the answer.

const SR = window.SpeechRecognition;
const FLUSH_MAX_MS = 3000; // ENTER waits at most this long for the last words after release

/** Chrome 142: on-device recognition (available, install, processLocally) and phrases all shipped. */
export const MIN_CHROME = 142;

/** Major version of Google Chrome, 0 for any other browser. */
export function chromeVersion() {
  if (/\bEdg\/|\bOPR\//.test(navigator.userAgent)) return 0;
  return Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
}

/** "old-browser" | "available" | "downloadable" | "downloading" | "unavailable" */
export async function localStatus(lang) {
  if (chromeVersion() < MIN_CHROME || !SR || typeof SR.available !== "function") return "old-browser";
  try {
    return await SR.available({ langs: [lang], processLocally: true });
  } catch {
    return "unavailable";
  }
}

/** Downloads the on-device model; needs a user gesture. */
export function installLocal(lang) {
  return SR.install({ langs: [lang], processLocally: true });
}

const join = (...parts) =>
  parts
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");

/** @param {{ lang: string, hints?: string[], onText: Function, onState: Function, debug?: Function | null, track?: MediaStreamTrack | null }} args */
export function createTalker({ lang, hints = [], onText, onState, debug = null, track = null }) {
  /** @type {SpeechRecognition | null} */
  let rec = null;
  let holding = false;
  let committed = "";
  let heard = ""; // words of the open session
  let waiters = [];
  const settle = () => waiters.splice(0).forEach((f) => f());
  const emit = () => onText(committed, heard);

  function start() {
    heard = "";
    const r = new SR();
    rec = r;
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.processLocally = true;
    if (hints.length && typeof SpeechRecognitionPhrase === "function") {
      try {
        r.phrases = hints.map((h) => new SpeechRecognitionPhrase(h, 3.0));
      } catch {
        // A rejected hint must not prevent recognition; Chrome still recognizes without it.
      }
    }
    if (debug) {
      for (const ev of ["start", "audiostart", "soundstart", "speechstart", "speechend", "soundend", "audioend", "nomatch", "end"]) r.addEventListener(ev, () => debug(ev));
      r.addEventListener("error", (e) => debug("error " + e.error));
      r.addEventListener("result", (e) => debug(`result ${e.resultIndex}/${e.results.length} "${e.results[e.resultIndex]?.[0]?.transcript}"`));
    }
    r.onresult = (e) => {
      if (r !== rec) return; // cleared
      heard = join(...Array.from(e.results, (x) => x[0].transcript));
      emit();
    };
    r.onerror = (e) => {
      if (r !== rec) return; // cleared
      if (e.error === "no-speech" || e.error === "aborted") return;
      // A fatal error kills the session: keep the words heard so far, release anyone
      // waiting for them and leave the error visible. The end event Chrome sends right
      // after is ignored (r !== rec), so no replacement session starts while held.
      rec = null;
      committed = join(committed, heard);
      heard = "";
      emit();
      settle();
      onState("error", e.error);
    };
    r.onend = () => {
      if (r !== rec) return; // cleared
      rec = null;
      committed = join(committed, heard);
      heard = "";
      emit();
      if (holding)
        start(); // Chrome ends a session on silence by itself
      else {
        onState("idle");
        settle();
      }
    };
    try {
      if (track && track.readyState === "live") r.start(track);
      else r.start();
    } catch (err) {
      rec = null;
      onState("error", String(err));
    }
  }

  return {
    hold() {
      if (holding) return;
      holding = true;
      onState("listening");
      if (!rec) start();
    },
    release() {
      if (!holding) return;
      holding = false;
      if (!rec) {
        // No session is left to finish (a fatal error or a start() that threw): the
        // error stays visible and no waiter is left hanging.
        settle();
        return;
      }
      onState("finishing");
      rec.stop(); // onend commits the last words
    },
    clear() {
      holding = false;
      committed = "";
      heard = "";
      const r = rec;
      rec = null;
      r?.abort();
      emit();
      settle();
    },
    /** resolves once the last words are in (or after maxMs) */
    settled(maxMs = FLUSH_MAX_MS) {
      if (!rec) return Promise.resolve();
      return new Promise((r) => {
        waiters.push(r);
        setTimeout(r, maxMs);
      });
    },
    text: () => join(committed, heard),
    holding: () => holding,
    busy: () => holding || rec !== null,
  };
}

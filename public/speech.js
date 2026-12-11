// Push-to-talk wrapper around the Web Speech API (Firefox 160+, Google Chrome).
// hold() starts listening, release() stops; onText(committed, live) fires on every change.

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

export const supported = Boolean(SR);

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

export function createTalker({ lang, local, hints = [], onText, onState, debug = null, opts = {} }) {
  let rec = null;
  let holding = false;
  let committed = ""; // text from finished sessions
  let sessionFinal = "";
  let sessionInterim = "";
  let atRelease = null;
  let waiters = [];
  const settle = () => waiters.splice(0).forEach((f) => f());

  const join = (...parts) => parts.map((p) => p.trim()).filter(Boolean).join(" ");
  const emit = () => onText(committed, join(sessionFinal, sessionInterim));

  function make() {
    const r = new SR();
    r.lang = lang;
    r.continuous = opts.continuous ?? true;
    r.interimResults = opts.interim ?? true;
    if (local && opts.local !== false) r.processLocally = true;
    if (debug) {
      for (const ev of ["start", "audiostart", "soundstart", "speechstart", "speechend", "soundend", "audioend", "nomatch", "end"])
        r.addEventListener(ev, () => debug(ev));
      r.addEventListener("error", (e) => debug("error " + e.error + (e.message ? " " + e.message : "")));
      r.addEventListener("result", (e) => debug(`result #${e.resultIndex}/${e.results.length} "${e.results[e.results.length - 1][0].transcript}"`));
    }
    if (opts.phrases !== false && hints.length && typeof SpeechRecognitionPhrase === "function") {
      try {
        r.phrases = hints.map((h) => new SpeechRecognitionPhrase(h, 3.0));
      } catch {}
    }
    r.onaudiostart = () => onState("listening");
    r.onresult = (e) => {
      let fin = "";
      let int = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += " " + t;
        else int += " " + t;
      }
      sessionFinal = fin;
      sessionInterim = int;
      emit();
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") onState("error", e.error);
    };
    r.onend = () => {
      let said = join(sessionFinal, sessionInterim);
      // Firefox can flush a stray "I" after stop(); drop a lone word that appeared only after release.
      if (atRelease !== null && said.startsWith(atRelease) && /^\s*I\.?$/.test(said.slice(atRelease.length))) said = atRelease;
      committed = join(committed, said);
      sessionFinal = sessionInterim = "";
      rec = null;
      emit();
      if (holding) start(); // Chrome ends sessions on its own; keep going while the key is down
      else {
        onState("idle");
        settle();
      }
    };
    return r;
  }

  function start() {
    atRelease = null;
    rec = make();
    try {
      rec.start();
      onState("starting");
    } catch (err) {
      onState("error", String(err));
    }
  }

  return {
    hold() {
      if (holding) return;
      holding = true;
      if (!rec) start();
    },
    release() {
      if (!holding) return;
      holding = false;
      atRelease = join(sessionFinal, sessionInterim);
      rec?.stop();
    },
    clear() {
      holding = false;
      rec?.abort();
      rec = null;
      committed = sessionFinal = sessionInterim = "";
      emit();
      settle();
    },
    /** resolves once the last words are in (or after maxMs) */
    settled(maxMs = 1500) {
      if (!rec) return Promise.resolve();
      return new Promise((r) => {
        waiters.push(r);
        setTimeout(r, maxMs);
      });
    },
    holding: () => holding,
    text: () => join(committed, sessionFinal, sessionInterim),
    busy: () => holding || rec !== null,
  };
}

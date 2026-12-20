// Types for the fake SpeechRecognition classes installed before page load
// (tests/fake-speech.ts, scripts/shots.ts) and for the window test switches they set. The kiosk page
// itself is typed by public/web-speech.d.ts in the public program; nothing here is shipped.
// The fakes pass plain objects where the real API passes event instances, so they get their
// own event shapes instead of the DOM lib's SpeechRecognitionEvent.

/** What the fakes pass to onresult: a plain object, not a real SpeechRecognitionEvent. */
interface FakeRecognitionEvent {
  resultIndex: number;
  results: FakeRecognitionResult[];
}

/** R(t, f) in tests/fake-speech.ts and the Object.assign in shots.ts: alternatives with isFinal. */
interface FakeRecognitionResult extends Array<FakeRecognitionAlternative> {
  isFinal: boolean;
}

interface FakeRecognitionAlternative {
  transcript: string;
}

type FakeRecognitionStatus = "unavailable" | "downloadable" | "downloading" | "available";

interface FakeRecognitionOptions {
  langs: string[];
  processLocally: boolean;
}

/** The instance contract the page relies on: it constructs the recognizer and calls
 *  start/stop/abort on it. The fakes' extra state (heard, res, the on* handlers) is their own. */
interface FakeRecognitionInstance {
  start(): void;
  stop(): void;
  abort(): void;
}

/** What window.SpeechRecognition may be in the scripts: constructable like the real API, with
 *  available() on every fake but install() only on the real Chrome one. */
interface FakeSpeechRecognitionStatic {
  new (): FakeRecognitionInstance;
  available?(o: FakeRecognitionOptions): Promise<FakeRecognitionStatus>;
  install?(o: FakeRecognitionOptions): Promise<boolean>;
}

/** The window test switches the scripts set before the page loads (CLAUDE.md push-to-talk rules). */
interface Window {
  /** shots.ts: the live fake recognizer, so the script can feed it words. */
  __rec?: { speak(t: string): void; stops?: number };
  /** ptt-check.ts: the recognizer event log the page reports through __debug. */
  __dbg?: [number, string][];
  /** ptt-check.ts: receives the page's recognizer event log messages. */
  __debug?: (msg: string) => void;
  /** ptt-check.ts: fake mic track factory the page uses instead of getUserMedia. */
  __micTrack?: () => Promise<MediaStreamTrack>;
  /** ptt-check.ts: plays a base64 clip through the fake mic; resolves to its duration in ms. */
  __play?: (k: string) => Promise<number>;
  /** browsers.ts: the install() result, stringified on failure. */
  __inst?: Promise<boolean | string>;
  /** The fake (or real) recognition constructor the page picks up. */
  SpeechRecognition?: FakeSpeechRecognitionStatic;
}

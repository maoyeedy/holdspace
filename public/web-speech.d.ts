// Types the browser ships but TypeScript's DOM lib leaves out (Web Speech recognition, unprefixed
// and on-device parts). Only what public/*.js uses. Spec: https://webaudio.github.io/web-speech-api/
interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message: string;
}
// Chrome 153+: when the recognised speech started and ended, in seconds on the session's audio
// timeline (0 at its first audio frame). Optional because Firefox has neither.
interface SpeechRecognitionResult {
  speechStartTime?: number;
  speechEndTime?: number;
}
interface SpeechRecognitionAlternative {
  speechStartTime?: number;
  speechEndTime?: number;
}
declare class SpeechRecognitionPhrase {
  constructor(phrase: string, boost?: number);
}
interface SpeechRecognitionOptions {
  langs: string[];
  processLocally: boolean;
}
declare class SpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  phrases: SpeechRecognitionPhrase[];
  start(track?: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
  onstart: ((e: Event) => void) | null;
  onend: ((e: Event) => void) | null;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEvent) => void) | null;
  addEventListener(type: "result", fn: (e: SpeechRecognitionEvent) => void): void;
  addEventListener(type: "error", fn: (e: SpeechRecognitionErrorEvent) => void): void;
  addEventListener(type: string, fn: (e: Event) => void): void;
  static available(o: SpeechRecognitionOptions): Promise<"unavailable" | "downloadable" | "downloading" | "available">;
  static install(o: SpeechRecognitionOptions): Promise<boolean>;
}
// __debug: set before the page loads (scripts/ptt-check.ts) to receive the recognizer's event log
interface Window {
  SpeechRecognition?: typeof SpeechRecognition;
  webkitSpeechRecognition?: typeof SpeechRecognition;
  __debug?: (msg: string) => void;
}

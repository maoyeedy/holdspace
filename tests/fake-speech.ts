import type { Page } from "@playwright/test";

export type FakeSpeechMode = "simple" | "growing" | "early";

export interface FakeSpeechOptions {
  mode?: FakeSpeechMode;
  status?: FakeRecognitionStatus;
  transcript?: string;
  interim?: string;
  scripted?: boolean;
  endDelay?: number | null;
  installResult?: boolean;
  installThrow?: boolean;
  userAgent?: string;
  error?: string;
  errorEndsSession?: boolean;
  startThrow?: boolean;
  rejectPhrases?: boolean;
}

export interface FakeErrorEvent {
  error: string;
}

export interface FakeController {
  heard: string[];
  res: FakeRecognitionResult[];
  live: boolean;
  stops: number;
  onstart: (() => void) | null;
  onresult: ((e: FakeRecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: FakeErrorEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
  speak(text: string): void;
  say(text: string, late: number): void;
  emit(final?: boolean, transcript?: string): void;
  end(): void;
}

declare global {
  interface Window {
    __pwRec?: FakeController;
    __pwEarly?: FakeController;
    __pwSay?: (text: string, late: number) => false | void;
    __pwStarts?: number;
    __pwInstances?: FakeController[];
    __pwPhrases?: { text: string; boost: number }[];
    SpeechRecognitionPhrase?: new (text: string, boost: number) => unknown;
  }
}

/** Installs the recognizer before any page module runs. All options are serializable. */
export async function installFakeSpeech(page: Page, options: FakeSpeechOptions = {}): Promise<void> {
  await page.addInitScript((opts: FakeSpeechOptions) => {
    if (opts.userAgent) Object.defineProperty(Object.getPrototypeOf(navigator), "userAgent", { configurable: true, get: () => opts.userAgent });
    const R = (text: string, final: boolean): FakeRecognitionResult => Object.assign([{ transcript: text }], { isFinal: final });
    const mode = opts.mode ?? "simple";
    const error = opts.error;

    class Fake implements FakeController {
      heard: string[] = [];
      res: FakeRecognitionResult[] = [];
      live = false;
      stops = 0;
      onstart: (() => void) | null = null;
      onresult: ((e: FakeRecognitionEvent) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: FakeErrorEvent) => void) | null = null;
      private timers: ReturnType<typeof setTimeout>[] = [];
      private listeners: Record<string, ((event: unknown) => void)[]> = {};

      static async available(): Promise<FakeRecognitionStatus> {
        const status = opts.status ?? "available";
        if ((status === "downloadable" || status === "downloading") && localStorage.getItem("holdspace-pw-installed") === "1") return "available";
        return status;
      }

      static async install(): Promise<boolean> {
        if (opts.installThrow) throw new Error("fake install failed");
        const ok = opts.installResult ?? true;
        if (ok) localStorage.setItem("holdspace-pw-installed", "1");
        return ok;
      }

      addEventListener(type: string, listener: (event: unknown) => void): void {
        (this.listeners[type] ??= []).push(listener);
      }

      private fire(type: string, event?: unknown): void {
        for (const listener of this.listeners[type] ?? []) listener(event);
      }

      start(): void {
        if (opts.startThrow) throw new Error("fake start failed");
        this.heard = [];
        this.res = [];
        this.live = true;
        this.stops = 0;
        this.timers = [];
        window.__pwRec = this;
        if (mode === "early") window.__pwEarly = this;
        (window.__pwInstances ??= []).push(this);
        window.__pwStarts = (window.__pwStarts ?? 0) + 1;
        this.onstart?.();
        this.fire("start");
        if (error) {
          this.timers.push(
            setTimeout(() => {
              const event = { error };
              this.onerror?.(event);
              this.fire("error", event);
              if (opts.errorEndsSession) {
                // Chrome ends the session right after reporting the error.
                this.live = false;
                this.onend?.();
                this.fire("end");
              }
            }, 0),
          );
        }
        const scripted = opts.scripted ?? mode === "simple";
        if (scripted && mode === "simple") {
          const interim = opts.interim ?? "let me ride";
          this.heard = interim.split(" ").filter(Boolean);
          this.timers.push(setTimeout(() => this.emit(false, interim), 100));
        }
      }

      emit(final = false, transcript?: string): void {
        const event: FakeRecognitionEvent = mode === "early" ? { resultIndex: 0, results: this.res } : { resultIndex: 0, results: [R(transcript ?? this.heard.join(" "), final)] };
        this.onresult?.(event);
        this.fire("result", event);
      }

      speak(text: string): void {
        if (mode === "early") return this.say(text, 100);
        this.heard.push(...text.split(" ").filter(Boolean));
        this.emit(false, mode === "growing" ? this.heard.slice(0, -1).join(" ") : undefined);
      }

      say(text: string, late: number): void {
        if (mode !== "early") return this.speak(text);
        const index = this.res.length;
        this.res.push(R(text, false));
        this.emit();
        this.timers.push(
          setTimeout(() => {
            if (!this.live) return;
            this.res[index] = R(text, true);
            this.emit();
          }, late),
        );
      }

      stop(): void {
        this.stops++;
        this.timers.forEach(clearTimeout);
        this.timers = [];
        if (opts.endDelay === null) return;
        this.timers.push(
          setTimeout(() => {
            if (mode === "early") {
              this.res = this.res.map((result) => R(result[0].transcript, true));
              this.emit();
            } else {
              const scripted = opts.scripted ?? mode === "simple";
              const text = scripted ? (opts.transcript ?? "let me ride the coaster") : this.heard.join(" ");
              if (text) this.emit(true, text);
            }
            this.live = false;
            this.onend?.();
            this.fire("end");
          }, opts.endDelay ?? 50),
        );
      }

      abort(): void {
        this.stops++;
        this.timers.forEach(clearTimeout);
        this.timers = [];
        this.live = false;
        setTimeout(() => {
          this.onend?.();
          this.fire("end");
        }, 10);
      }

      end(): void {
        this.live = false;
        this.onend?.();
        this.fire("end");
      }
    }

    window.__pwPhrases = [];
    window.SpeechRecognitionPhrase = class {
      text: string;
      boost: number;
      constructor(text: string, boost: number) {
        this.text = text;
        this.boost = boost;
        window.__pwPhrases!.push({ text, boost });
        if (opts.rejectPhrases) throw new Error("fake phrase rejected");
      }
    };
    window.__pwSay = (text: string, late: number) => {
      const early = window.__pwEarly;
      return early?.live ? early.say(text, late) : false;
    };
    window.SpeechRecognition = Fake;
  }, options);
}

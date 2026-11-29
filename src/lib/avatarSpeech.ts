import { useSyncExternalStore } from "react";

/**
 * Speech controller shared by the 3D avatar and the UI.
 * speak(text) -> browser text-to-speech (if available) + a text-driven mouth
 * timeline. Swap in a real TTS/phoneme stream later by calling
 * setMouthTarget() yourself with viseme names ("AA","EE","II","OO","MM","FV","CC","rest").
 */
export type Viseme = "rest" | "MM" | "AA" | "EE" | "II" | "OO" | "FV" | "CC";

interface State {
  speaking: boolean;
  caption: string;
  muted: boolean;
}

let state: State = { speaking: false, caption: "", muted: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (p: Partial<State>) => {
  state = { ...state, ...p };
  emit();
};

export const useSpeechState = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => state,
  );

// ---- mouth target, read every frame by the avatar --------------------------
let text = "";
let charPos = 0;
let active = false;
const CPS = 13; // characters per second at rate 1 (resynced by TTS boundary events)
let externalTarget: Viseme | null = null;

export const setMouthTarget = (v: Viseme | null) => (externalTarget = v);

const MAP: Record<string, Viseme> = {};
for (const c of "a") MAP[c] = "AA";
for (const c of "e") MAP[c] = "EE";
for (const c of "iy") MAP[c] = "II";
for (const c of "ouw") MAP[c] = "OO";
for (const c of "mbp") MAP[c] = "MM";
for (const c of "fv") MAP[c] = "FV";

/** Called every frame by the avatar with delta seconds; returns the current viseme. */
export function tickMouth(dt: number): Viseme {
  if (externalTarget) return externalTarget;
  if (!active) return "rest";
  charPos += dt * CPS * rate;
  if (charPos >= text.length) {
    if (!utter) finish(); // silent mode ends on its own; TTS ends via onend
    return "rest";
  }
  const ch = text[Math.floor(charPos)].toLowerCase();
  if (ch === " " || /[.,!?;:]/.test(ch)) return "rest";
  return MAP[ch] ?? "CC";
}

// ---- speaking --------------------------------------------------------------
let utter: SpeechSynthesisUtterance | null = null;
let rate = 1;

function finish() {
  active = false;
  utter = null;
  set({ speaking: false });
}

export function stop() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  finish();
}

export function setMuted(muted: boolean) {
  set({ muted });
  if (muted) stop();
}

export function speak(t: string, opts: { rate?: number } = {}) {
  stop();
  text = t;
  charPos = 0;
  rate = opts.rate ?? 1;
  active = true;
  set({ speaking: true, caption: t });

  if (state.muted || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(t);
  u.rate = rate;
  u.pitch = 0.95;
  const voices = window.speechSynthesis.getVoices();
  const v =
    voices.find((x) => /en-(IN|GB|US)/i.test(x.lang) && /male|daniel|rishi|alex/i.test(x.name)) ??
    voices.find((x) => /^en/i.test(x.lang));
  if (v) u.voice = v;
  u.onboundary = (e) => {
    if (e.name === "word") charPos = e.charIndex;
  };
  u.onend = u.onerror = () => {
    if (utter === u) finish();
  };
  utter = u;
  window.speechSynthesis.speak(u);
}

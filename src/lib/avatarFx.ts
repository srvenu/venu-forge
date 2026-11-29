import { useSyncExternalStore } from "react";
import * as THREE from "three";

/**
 * Shared state for the hologram entry + the small touch glitch.
 * A single owner (AvatarParticles) advances `time`; everything else reads.
 *
 * mode: intro -> eagle-eye camera descent, dust condenses, scan reveals the model (once per session)
 *       idle  -> normal avatar; a tap plays a short, local "digital glitch" at the touch point
 */
export type FxMode = "intro" | "idle";

export const INTRO_SECONDS = 6.6;
export const MODEL_HEIGHT = 1.9; // reveal sweep height (m)
export const MODEL_BOTTOM = 0.88; // projection fades out below this height (waist) into the emitter
export const MODEL_TOP = MODEL_HEIGHT + 0.25;

/** How strongly the hologram look applies per mesh: the real face stays photoreal. */
export function holoWeightFor(meshName: string) {
  if (/Eyeball|Eyelid|Lash|Teeth|Tongue|Gum|Mouth/i.test(meshName)) return 0.45;
  if (/Head/i.test(meshName)) return 0.6;
  if (/Hair/i.test(meshName)) return 0.7;
  return 0.9;
}

const reduced =
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Run something only the first time per browser session (e.g. the intro, the greeting, the wave). */
export function onceThisSession(key: string) {
  try {
    if (sessionStorage.getItem(key) === "1") return false;
    sessionStorage.setItem(key, "1");
  } catch {
    /* storage unavailable: fall through and allow it */
  }
  return true;
}
const INTRO_KEY = "venu_intro_seen";
const introSeen = () => {
  try {
    // ?intro=1 forces a replay (handy while developing)
    return sessionStorage.getItem(INTRO_KEY) === "1" && !/[?&]intro=1/.test(window.location.search);
  } catch {
    return false;
  }
};
export const markIntroSeen = () => {
  try {
    sessionStorage.setItem(INTRO_KEY, "1");
  } catch {
    /* ignore */
  }
};
const skipIntro = !!reduced || (typeof window !== "undefined" && introSeen());


export const fx = {
  mode: (skipIntro ? "idle" : "intro") as FxMode,
  time: 0,
  modeStart: 0,
  reveal: skipIntro ? 1 : 0, // 0..1 solid-model reveal
  fade: skipIntro ? 0 : 1, // particle opacity (intro)
  cameraT: skipIntro ? 1 : 0, // 0..1 eagle-eye descent progress
  introDone: skipIntro,
  // A hologram is only light: touching it can't move it, a finger just blocks the rays.
  touch: { active: false, point: new THREE.Vector3(), k: 0 },
  meshes: [] as { mesh: THREE.SkinnedMesh; weight: number }[],
};

if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __fx: typeof fx }).__fx = fx; // dev-only: scrub the timeline from the console

/** Shared uniforms for the dissolve shader patch. */
export const uReveal = { value: fx.reveal };
export const uEdge = { value: 0 };
export const uHolo = { value: 1 }; // hologram look strength (always on)
export const uTime = { value: 0 };
export const EMITTER_LENS = new THREE.Vector3(0, 0.8, 0); // where the projection comes from
export const uEmit = { value: EMITTER_LENS };
export const uTouch = { value: new THREE.Vector3(0, -9, 0) }; // world point where a finger blocks the light
export const uTouchK = { value: 0 }; // 0..1 how strongly the finger blocks the rays
export const uTouchR = { value: 0.04 }; // finger radius (m)

let snapshot = { mode: fx.mode, introDone: fx.introDone };
const listeners = new Set<() => void>();
export const emitFx = () => {
  if (snapshot.mode !== fx.mode || snapshot.introDone !== fx.introDone) {
    snapshot = { mode: fx.mode, introDone: fx.introDone };
    listeners.forEach((l) => l());
  }
};
export const useFx = () =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => snapshot,
  );

export function setMode(mode: FxMode) {
  fx.mode = mode;
  fx.modeStart = fx.time;
  emitFx();
}


/**
 * Patch a material so fragments above a rising world-space height are discarded,
 * with a glowing blue edge at the cut (the "projection scan").
 */
export function patchReveal(mat: THREE.Material, holoWeight = 1, neckBlend = false) {
  const m = mat as THREE.MeshStandardMaterial;
  if ((m.userData as { revealPatched?: boolean }).revealPatched) return;
  (m.userData as { revealPatched?: boolean }).revealPatched = true;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uReveal = uReveal;
    shader.uniforms.uEdge = uEdge;
    shader.uniforms.uHolo = uHolo;
    shader.uniforms.uTime = uTime;
    shader.uniforms.uEmit = uEmit;
    shader.uniforms.uTouch = uTouch;
    shader.uniforms.uTouchK = uTouchK;
    shader.uniforms.uTouchR = uTouchR;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vWY;\nvarying vec3 vWP;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWY = vWP.y;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying float vWY;\nvarying vec3 vWP;\nuniform float uReveal;\nuniform float uEdge;\nuniform float uHolo;\nuniform float uTime;\nuniform vec3 uEmit;\nuniform vec3 uTouch;\nuniform float uTouchK;\nuniform float uTouchR;`,
      )
      .replace(
        "void main() {",
        `void main() {
          float cut = ${MODEL_BOTTOM.toFixed(2)} + uReveal * ${(MODEL_TOP - MODEL_BOTTOM).toFixed(2)};
          float edgeD = cut - vWY;
          bool scaf = false;
          if (uEdge > 0.5 && edgeD < 0.0) {
            // construction scaffold just ahead of the scan edge: a glowing dot-matrix + grid lines
            if (edgeD < -0.5) discard;
            vec2 gq = fract(vWP.xy * 34.0 + vWP.z * 13.0) - 0.5;
            float dots = step(length(gq), 0.2);
            float lines = step(abs(gq.x), 0.035) + step(abs(gq.y), 0.035);
            float sparse = step(0.55, fract(sin(dot(floor(vWP.xy * 34.0), vec2(7.13, 19.7))) * 4375.5));
            if (dots + lines * sparse < 0.5) discard;
            scaf = true;
          }
          // projection dissolves into the emitter below the waist (screen-door fade)
          float bf = smoothstep(${MODEL_BOTTOM.toFixed(2)}, ${(MODEL_BOTTOM + 0.26).toFixed(2)}, vWY);
          float dh = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233)) + floor(uTime * 18.0)) * 43758.5453);
          if (dh > bf) discard;
          // a finger in the beam blocks the rays: everything behind it (seen from the emitter) loses its light
          float shadowK = 0.0;
          float contactG = 0.0;
          if (uTouchK > 0.001) {
            vec3 rv = vWP - uEmit;
            float Lr = length(rv);
            vec3 rd = rv / max(Lr, 0.0001);
            vec3 tp = uTouch - uEmit;
            float sT = dot(tp, rd);
            float dperp = length(tp - rd * sT);
            float inCone = smoothstep(uTouchR * 1.35, uTouchR * 0.75, dperp) * step(0.0, sT);
            float behind = smoothstep(0.02, 0.07, Lr - sT);
            shadowK = inCone * behind * uTouchK;
            float dcx = length(vWP - uTouch);
            contactG = exp(-dcx * dcx / 0.0025) * uTouchK;
            float dh2 = fract(sin(dot(floor(gl_FragCoord.xy * 0.5), vec2(39.3468, 11.135))) * 43758.5453);
            if (dh2 < shadowK * 0.7) discard;
          }`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
          float hw = ${holoWeight.toFixed(3)};
          if (uHolo * hw > 0.001) {
            vec3 hn = normalize(vNormal);
            vec3 hv = normalize(vViewPosition);
            float fr = pow(1.0 - abs(dot(hn, hv)), 2.6);
            vec3 col0 = gl_FragColor.rgb;
            float lum = dot(col0, vec3(0.299, 0.587, 0.114));
            // cyan projection grade that keeps the real skin / cloth detail
            vec3 graded = mix(col0, vec3(lum) * vec3(0.45, 1.0, 1.45), 0.74) * 1.45 + vec3(0.0, 0.05, 0.12);
            float scan = 0.955 + 0.045 * sin(vWY * 900.0 - uTime * 6.0);
            float roll = 1.0 + 0.12 * smoothstep(0.97, 1.0, sin(vWY * 3.0 - uTime * 0.9));
            float flick = 0.97 + 0.03 * sin(uTime * 31.0 + vWY * 4.0);
            vec3 holo = graded * scan * roll * flick + vec3(0.25, 0.8, 1.0) * fr * 1.1;
            gl_FragColor.rgb = mix(col0, holo, uHolo * hw);
          }
          gl_FragColor.rgb += vec3(0.2, 0.6, 1.0) * exp(-abs(vWY - ${(MODEL_BOTTOM + 0.12).toFixed(2)}) * 22.0) * 1.1;
          gl_FragColor.rgb *= 1.0 - 0.97 * shadowK;
          gl_FragColor.rgb += vec3(0.35, 0.95, 1.0) * contactG * 1.5;
          if (uEdge > 0.5) {
            float g = exp(-max(edgeD, 0.0) * 26.0);
            gl_FragColor.rgb += vec3(0.15, 0.55, 1.0) * g * 2.2;
          }
          if (scaf) {
            float fade = 1.0 - smoothstep(0.0, 0.5, -edgeD);
            float tw = 0.75 + 0.25 * sin(uTime * 9.0 + vWP.y * 40.0 + vWP.x * 23.0);
            gl_FragColor = vec4(vec3(0.25, 0.85, 1.0) * (0.5 + 1.4 * fade) * tw, 1.0);
          }`,
      );
  };
  m.customProgramCacheKey = () => `reveal-v10-${holoWeight}-${neckBlend}`;
  m.needsUpdate = true;
}

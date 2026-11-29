# 3D avatar (`/experience`)

Igloo-style full-screen scene: scroll moves the camera wide -> bust -> face; the avatar idles, waves once, and speaks.

## Files
- `public/models/venu.glb` (3.3 MB) - optimised from the Blender export (hair simplified, textures 2048 webp, meshopt).
  Clips: `Idle` (loop), `Gesture` (loop, while speaking), `Wave` (once), `Visemes` (8 single-frame mouth poses, never played).
- `src/components/three/Avatar.tsx` - loads the model, plays clips, blends the mouth bones from the `Visemes` poses every frame.
- `src/components/three/ExperienceScene.tsx` - lights, glossy floor, particles, scroll camera rig.
- `src/lib/avatarSpeech.ts` - `speak(text)`: browser text-to-speech + text-driven mouth timeline. `setMouthTarget("AA")` lets a real TTS/phoneme stream drive the mouth instead.
- `src/lib/avatarAgent.ts` - **the LLM hook**: `askAgent(history) -> reply text`. Offline stub today; the commented block calls the existing `/.netlify/functions/chat` (Groq).
- `src/pages/Experience.tsx` - page UI (chapters, captions, chat box, mute).

## Connecting the LLM
Edit `askAgent` in `src/lib/avatarAgent.ts`. Whatever string it returns is spoken and lip-synced. For streaming, call `speak()` per sentence.

## Rebuilding the model
Source is the Blender project (`venu_full_body_suit_realistic.blend`). Export GLB with all actions, keep `Idle`, `Gesture`, `Wave`, `Visemes`, then simplify the hair and compress with glTF-Transform (see the notes in the Blender project README).

## Hologram entry + light-blocking touch
- `src/lib/avatarFx.ts` - shared state + the shader patch (`patchReveal`): scan-reveal, hologram look (the real skin / vest / shirt albedo with a cyan projection grade, fine raster lines, soft rim glow; `holoWeightFor()` sets the strength per mesh), waist dissolve, and the finger shadow. `EMITTER_LENS` is where the projection comes from.
- `src/components/three/AvatarParticles.tsx` - intro only (once per session): ~18k blue 0/1 digits and data bits are pulled together by ~650 light rays from the emitter lens, condensing bottom-up while a scan ring reveals the figure. Particles bounce off the emitter top and floor.
- `src/components/three/DigitRain.tsx` + `src/lib/glyphs.ts` - falling binary digits behind the figure during the intro. Just ahead of the scan edge the model shows as a glowing dot-matrix scaffold (`scaf` in `avatarFx.ts`).
- `src/components/three/TouchContact.tsx` - a hologram is only light, so touching it does NOT move or break it. While a finger is held in the beam the light lands on the fingertip (glow + ripple, rays converge on it) and the part of the figure behind the finger, as seen from the emitter, loses its light (a real cone shadow computed in the material shader from `uEmit`, `uTouch`, `uTouchR`). Releasing restores the light.
- `src/components/three/HoloPlatform.tsx` - the projector pedestal + light cone.
- Camera (`ExperienceScene.tsx`): eagle's-eye dive, then a cinematic chest-up close-up (`SHOTS`, 28 deg lens), slow push-in on scroll, faint handheld drift; CSS film grain + vignette in `Experience.tsx`.
- **Once per session**: the intro, the wave and the spoken greeting each play once per browser session (`sessionStorage` keys `venu_intro_seen`, `venu_waved`, `venu_greeted`). Add `?intro=1` to replay the intro. `prefers-reduced-motion` always skips it.
- The look is always the hologram (no toggle). Dev only: `window.__fx` exposes the timeline/touch state in the console.

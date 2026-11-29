import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EMITTER_LENS, fx, MODEL_BOTTOM, uTouch, uTouchK, uTouchR } from "@/lib/avatarFx";

const PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.08); // roughly the front surface of the figure
const BEAMS = 9;

function glowTexture(ring: boolean) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (ring) {
    grad.addColorStop(0, "rgba(120,220,255,0)");
    grad.addColorStop(0.72, "rgba(120,220,255,0)");
    grad.addColorStop(0.86, "rgba(150,235,255,0.9)");
    grad.addColorStop(1, "rgba(120,220,255,0)");
  } else {
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.18, "rgba(150,235,255,0.85)");
    grad.addColorStop(0.5, "rgba(60,160,255,0.25)");
    grad.addColorStop(1, "rgba(40,120,255,0)");
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * A hologram is only light, so you cannot push it around. Touch (hold) and your finger simply
 * intercepts the rays: the light lands on the fingertip (glow + ripple), the beam stops there, and
 * the part of the figure behind the finger - seen from the emitter - goes dark (shadow computed in
 * the material shader from the emitter, the finger position and `uTouchR`). Release restores the light.
 */
export default function TouchContact() {
  const { gl, camera, raycaster } = useThree();
  const glow = useRef<THREE.Sprite>(null);
  const ripple = useRef<THREE.Sprite>(null);
  const beams = useRef<THREE.LineSegments>(null);
  const textures = useMemo(() => ({ glow: glowTexture(false), ring: glowTexture(true) }), []);
  const beamPos = useMemo(() => new Float32Array(BEAMS * 6), []);
  const target = useMemo(() => new THREE.Vector3(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const locate = (e: PointerEvent) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
      raycaster.setFromCamera(ndc, camera);
      const p = raycaster.ray.intersectPlane(PLANE, hit);
      if (!p) return false;
      if (Math.abs(p.x) > 0.8 || p.y < MODEL_BOTTOM + 0.04 || p.y > 2.0) return false;
      target.copy(p);
      return true;
    };
    const down = (e: PointerEvent) => {
      const el = e.target;
      if (fx.mode !== "idle" || (el instanceof Element && el.closest("form,button,a,input"))) return;
      if (locate(e)) {
        if (!fx.touch.active) fx.touch.point.copy(target);
        fx.touch.active = true;
      }
    };
    const move = (e: PointerEvent) => {
      if (fx.touch.active && locate(e)) return;
    };
    const up = () => {
      fx.touch.active = false;
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [gl, camera, raycaster, target, hit]);

  useFrame((state, dt) => {
    const tch = fx.touch;
    // finger follows the pointer smoothly; the blocking strength eases in/out
    tch.point.lerp(target, 1 - Math.exp(-dt * 25));
    tch.k += ((tch.active && fx.mode === "idle" ? 1 : 0) - tch.k) * (1 - Math.exp(-dt * 16));
    if (tch.k < 0.003) tch.k = 0;
    uTouch.value.copy(tch.point);
    uTouchK.value = tch.k;

    const on = tch.k > 0.01;
    const time = state.clock.elapsedTime;
    if (glow.current) {
      glow.current.visible = on;
      glow.current.position.copy(tch.point);
      const s = (0.2 + 0.03 * Math.sin(time * 18)) * (0.6 + 0.4 * tch.k);
      glow.current.scale.set(s, s, 1);
      (glow.current.material as THREE.SpriteMaterial).opacity = tch.k;
    }
    if (ripple.current) {
      ripple.current.visible = on;
      ripple.current.position.copy(tch.point);
      const f = (time * 1.3) % 1;
      const s = 0.06 + f * uTouchR.value * 5;
      ripple.current.scale.set(s, s, 1);
      (ripple.current.material as THREE.SpriteMaterial).opacity = (1 - f) * tch.k * 0.9;
    }
    if (beams.current) {
      beams.current.visible = on;
      for (let b = 0; b < BEAMS; b++) {
        const a = (b / BEAMS) * Math.PI * 2;
        const o = b * 6;
        // from the lens, converging onto the fingertip: this is the light being stopped
        beamPos[o] = EMITTER_LENS.x + Math.cos(a) * 0.1;
        beamPos[o + 1] = EMITTER_LENS.y + 0.01;
        beamPos[o + 2] = EMITTER_LENS.z + Math.sin(a) * 0.1;
        beamPos[o + 3] = tch.point.x + Math.cos(a) * uTouchR.value * 0.5;
        beamPos[o + 4] = tch.point.y + Math.sin(a) * uTouchR.value * 0.5;
        beamPos[o + 5] = tch.point.z + 0.01;
      }
      (beams.current.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (beams.current.material as THREE.LineBasicMaterial).opacity = 0.5 * tch.k;
    }
  });

  return (
    <>
      <sprite ref={glow} visible={false}>
        <spriteMaterial map={textures.glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <sprite ref={ripple} visible={false}>
        <spriteMaterial map={textures.ring} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <lineSegments ref={beams} frustumCulled={false} visible={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" array={beamPos} count={BEAMS * 2} itemSize={3} usage={THREE.DynamicDrawUsage} />
        </bufferGeometry>
        <lineBasicMaterial color="#8fe6ff" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </lineSegments>
    </>
  );
}

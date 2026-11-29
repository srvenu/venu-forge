import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { glyphTexture } from "@/lib/glyphs";
import {
  emitFx,
  EMITTER_LENS,
  fx,
  INTRO_SECONDS,
  markIntroSeen,
  MODEL_BOTTOM,
  MODEL_TOP,
  setMode,
  uEdge,
  uHolo,
  uReveal,
  uTime,
} from "@/lib/avatarFx";

const N = 18000;
const RAYS = 650;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

// Particles are a mix of binary digits (0/1) and square "data bits"
const vert = /* glsl */ `
  attribute float aSeed;
  uniform float uSize;
  uniform float uPx;
  uniform float uTime;
  varying float vA;
  varying float vG;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float tw = 0.65 + 0.35 * sin(uTime * 3.0 + aSeed * 40.0);
    float isG = step(0.4, fract(aSeed * 3.7));
    vG = isG > 0.5 ? step(0.5, fract(aSeed * 7.13)) : -1.0;
    float base = uSize * uPx * (0.6 + aSeed * 0.9) * tw / max(0.4, -mv.z);
    gl_PointSize = clamp(base * (isG > 0.5 ? 1.5 : 1.0), isG > 0.5 ? 5.0 : 1.4, 14.0);
    vA = 0.5 + 0.5 * aSeed;
    gl_Position = projectionMatrix * mv;
  }
`;
const frag = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uFade;
  varying float vA;
  varying float vG;
  void main() {
    if (vG > -0.5) {
      vec2 uv = vec2((gl_PointCoord.x + vG) * 0.5, 1.0 - gl_PointCoord.y);
      float a = texture2D(uTex, uv).a;
      if (a < 0.06) discard;
      gl_FragColor = vec4(vec3(0.25, 0.75, 1.0), clamp(a * vA * 0.9, 0.0, 1.0) * uFade);
      return;
    }
    vec2 c = abs(gl_PointCoord - 0.5);
    float d = max(c.x, c.y);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.2, d);
    vec3 col = mix(vec3(0.08, 0.42, 1.0), vec3(0.45, 0.9, 1.0), a * a);
    gl_FragColor = vec4(col, clamp(a * vA, 0.0, 1.0) * uFade);
  }
`;

const rayVert = /* glsl */ `
  attribute float aA;
  attribute float aT;
  varying float vA2;
  varying float vT;
  void main() {
    vA2 = aA;
    vT = aT;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const rayFrag = /* glsl */ `
  uniform float uFade;
  varying float vA2;
  varying float vT;
  void main() {
    vec3 col = mix(vec3(0.6, 0.95, 1.0), vec3(0.1, 0.5, 1.0), vT);
    gl_FragColor = vec4(col, vA2 * (0.16 + 0.5 * (1.0 - vT)) * uFade);
  }
`;

/**
 * Entry animation (played once per session): blue dust + binary digits are pulled together by light
 * rays from the emitter lens, condensing bottom-up into the figure while a scan ring reveals the model.
 * The particles bounce off the emitter top and the floor.
 */
export default function AvatarParticles() {
  const { gl, camera, pointer, raycaster } = useThree();
  const pointsRef = useRef<THREE.Points>(null);
  const raysRef = useRef<THREE.LineSegments>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  const data = useMemo(
    () => ({
      pos: new Float32Array(N * 3),
      vel: new Float32Array(N * 3),
      tgt: new Float32Array(N * 3),
      act: new Float32Array(N), // time at which the particle starts homing in
      seed: new Float32Array(N),
      meshOf: new Uint8Array(N),
      vIdx: new Uint32Array(N),
      rayIdx: Int32Array.from({ length: RAYS }, (_, r) => Math.floor((r * N) / RAYS)),
      rayPos: new Float32Array(RAYS * 6),
      rayA: new Float32Array(RAYS * 2),
      rayT: Float32Array.from({ length: RAYS * 2 }, (_, k) => k & 1),
      built: false,
      frame: 0,
    }),
    [],
  );

  const uniforms = useMemo(
    () => ({ uFade: { value: 1 }, uSize: { value: 0.05 }, uPx: { value: 1 }, uTime: { value: 0 }, uTex: { value: glyphTexture() } }),
    [],
  );
  const rayUniforms = useMemo(() => ({ uFade: { value: 1 } }), []);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const ray = useMemo(() => new THREE.Ray(), []);

  function updateTargets(parityOnly: boolean) {
    const ms = fx.meshes;
    const parity = data.frame % 3;
    for (let i = 0; i < N; i++) {
      if (parityOnly && i % 3 !== parity) continue;
      const m = ms[data.meshOf[i]].mesh;
      m.getVertexPosition(data.vIdx[i], tmp);
      tmp.applyMatrix4(m.matrixWorld);
      data.tgt[i * 3] = tmp.x;
      data.tgt[i * 3 + 1] = tmp.y;
      data.tgt[i * 3 + 2] = tmp.z;
    }
  }

  function build() {
    const ms = fx.meshes;
    if (!ms.length) return false;
    const total = ms.reduce((s, m) => s + m.weight, 0);
    let p = 0;
    ms.forEach((m, mi) => {
      const count = mi === ms.length - 1 ? N - p : Math.round((N * m.weight) / total);
      const verts = m.mesh.geometry.attributes.position.count;
      for (let k = 0; k < count && p < N; k++, p++) {
        data.meshOf[p] = mi;
        data.vIdx[p] = Math.floor(Math.random() * verts);
      }
    });
    for (let i = 0; i < N; i++) {
      data.seed[i] = Math.random();
      // starting dust cloud: wide disc above and around the figure
      const a = Math.random() * Math.PI * 2;
      const r = 1.2 + Math.random() * 4.5;
      data.pos[i * 3] = Math.cos(a) * r;
      data.pos[i * 3 + 1] = 0.4 + Math.random() * 6;
      data.pos[i * 3 + 2] = Math.sin(a) * r;
    }
    updateTargets(false);
    // keep particles on the visible upper body only
    for (let tries = 0; tries < 10; tries++) {
      let again = false;
      for (let i = 0; i < N; i++) {
        if (data.tgt[i * 3 + 1] < MODEL_BOTTOM + 0.05) {
          const verts = ms[data.meshOf[i]].mesh.geometry.attributes.position.count;
          data.vIdx[i] = Math.floor(Math.random() * verts);
          again = true;
        }
      }
      if (!again) break;
      updateTargets(false);
    }
    // bottom-up arrival
    for (let i = 0; i < N; i++) {
      const y = clamp01((data.tgt[i * 3 + 1] - MODEL_BOTTOM) / (MODEL_TOP - MODEL_BOTTOM));
      data.act[i] = 0.9 + y * 2.3 + Math.random() * 0.5;
    }
    data.built = true;
    return true;
  }

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (!data.built && !build()) return;

    fx.time += dt;
    const t = fx.time;
    const tm = t - fx.modeStart;
    uniforms.uTime.value = t;
    uTime.value = t;
    uHolo.value = 1; // always a hologram
    uniforms.uPx.value = gl.domElement.height / (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360));

    // ---- intro timeline ---------------------------------------------------
    if (fx.mode === "intro") {
      fx.cameraT = smooth((tm - 0.2) / 4.8);
      fx.reveal = smooth((tm - 3.5) / 2.7);
      if (tm >= INTRO_SECONDS) {
        fx.introDone = true;
        fx.reveal = 1;
        fx.cameraT = 1;
        markIntroSeen();
        setMode("idle");
      }
    }
    emitFx();

    fx.fade = 1 - smooth(fx.reveal / 0.85);
    uniforms.uFade.value = fx.fade;
    rayUniforms.uFade.value = fx.fade;
    uReveal.value = fx.reveal;
    uEdge.value = fx.reveal < 0.999 ? 1 : 0;

    const intro = fx.mode === "intro";
    if (pointsRef.current) pointsRef.current.visible = intro;
    if (raysRef.current) raysRef.current.visible = intro;
    if (ringRef.current) {
      const y = MODEL_BOTTOM + fx.reveal * (MODEL_TOP - MODEL_BOTTOM);
      ringRef.current.position.y = y;
      ringRef.current.visible = intro && fx.reveal > 0.005 && fx.reveal < 0.995;
      (ringRef.current.material as THREE.MeshBasicMaterial).opacity = 0.9 * Math.sin(Math.PI * clamp01(fx.reveal));
    }
    if (!intro) return;

    // ---- simulate ---------------------------------------------------------
    data.frame++;
    updateTargets(true);

    raycaster.setFromCamera(pointer, camera);
    ray.copy(raycaster.ray);
    const ox = ray.origin.x, oy = ray.origin.y, oz = ray.origin.z;
    const rx = ray.direction.x, ry = ray.direction.y, rz = ray.direction.z;
    const R = 0.42;
    const pushOn = state.pointer.x !== 0 || state.pointer.y !== 0;

    const { pos, vel, tgt, act, seed } = data;
    for (let i = 0; i < N; i++) {
      const ix = i * 3;
      let px = pos[ix], py = pos[ix + 1], pz = pos[ix + 2];
      let vx = vel[ix], vy = vel[ix + 1], vz = vel[ix + 2];
      if (t >= act[i]) {
        // spring toward the live target (small swirl for a curved arrival)
        const ex = tgt[ix] - px, ey = tgt[ix + 1] - py, ez = tgt[ix + 2] - pz;
        const k = 16, c = 6.2;
        vx += (ex * k - vx * c - ez * 1.3) * dt;
        vy += (ey * k - vy * c) * dt;
        vz += (ez * k - vz * c + ex * 1.3) * dt;
      } else {
        // free dust: drag + tiny wander
        const s = seed[i] * 40;
        vx += (Math.sin(t * 0.9 + s) * 0.35 - vx * 1.3) * dt;
        vy += (Math.cos(t * 0.7 + s * 1.3) * 0.25 - vy * 1.3) * dt;
        vz += (Math.sin(t * 0.8 + s * 0.7) * 0.35 - vz * 1.3) * dt;
      }
      if (pushOn) {
        const dx = px - ox, dy = py - oy, dz = pz - oz;
        const along = dx * rx + dy * ry + dz * rz;
        const cx = dx - rx * along, cy = dy - ry * along, cz = dz - rz * along;
        const d2 = cx * cx + cy * cy + cz * cz;
        if (d2 < R * R && along > 0) {
          const d = Math.sqrt(d2) || 0.001;
          const f = (1 - d / R) * 55 * dt;
          vx += (cx / d) * f;
          vy += (cy / d) * f;
          vz += (cz / d) * f;
        }
      }
      px += vx * dt; py += vy * dt; pz += vz * dt;
      // collisions: top of the emitter and the floor (bounce, lose energy)
      if (vy < 0) {
        if (py < EMITTER_LENS.y && py > EMITTER_LENS.y - 0.12 && px * px + pz * pz < 0.17) {
          py = EMITTER_LENS.y; vy = -vy * 0.35; vx *= 0.8; vz *= 0.8;
        } else if (py < 0.01) {
          py = 0.01; vy = -vy * 0.3; vx *= 0.7; vz *= 0.7;
        }
      }
      pos[ix] = px; pos[ix + 1] = py; pos[ix + 2] = pz;
      vel[ix] = vx; vel[ix + 1] = vy; vel[ix + 2] = vz;
    }
    const attr = pointsRef.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (attr) attr.needsUpdate = true;

    // light rays from the emitter lens to the particles that are travelling into place
    if (raysRef.current) {
      const { rayIdx, rayPos, rayA } = data;
      for (let r = 0; r < RAYS; r++) {
        const i = rayIdx[r];
        const ix = i * 3;
        const ang = seed[i] * 40;
        const o = r * 6;
        rayPos[o] = Math.cos(ang) * 0.12;
        rayPos[o + 1] = EMITTER_LENS.y + 0.01;
        rayPos[o + 2] = Math.sin(ang) * 0.12;
        rayPos[o + 3] = pos[ix];
        rayPos[o + 4] = pos[ix + 1];
        rayPos[o + 5] = pos[ix + 2];
        const dist = Math.hypot(tgt[ix] - pos[ix], tgt[ix + 1] - pos[ix + 1], tgt[ix + 2] - pos[ix + 2]);
        const a = t >= act[i] - 0.4 ? clamp01(dist * 3.5) : 0;
        rayA[r * 2] = rayA[r * 2 + 1] = Math.max(a, 0.12);
      }
      const g = raysRef.current.geometry;
      (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (g.attributes.aA as THREE.BufferAttribute).needsUpdate = true;
    }
  });

  return (
    <>
      <points ref={pointsRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" array={data.pos} count={N} itemSize={3} usage={THREE.DynamicDrawUsage} />
          <bufferAttribute attach="attributes-aSeed" array={data.seed} count={N} itemSize={1} />
        </bufferGeometry>
        <shaderMaterial vertexShader={vert} fragmentShader={frag} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* light rays that pull the body together */}
      <lineSegments ref={raysRef} frustumCulled={false} visible={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" array={data.rayPos} count={RAYS * 2} itemSize={3} usage={THREE.DynamicDrawUsage} />
          <bufferAttribute attach="attributes-aA" array={data.rayA} count={RAYS * 2} itemSize={1} usage={THREE.DynamicDrawUsage} />
          <bufferAttribute attach="attributes-aT" array={data.rayT} count={RAYS * 2} itemSize={1} />
        </bufferGeometry>
        <shaderMaterial vertexShader={rayVert} fragmentShader={rayFrag} uniforms={rayUniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </lineSegments>

      {/* scanner ring that rides the reveal edge */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.52, 0.56, 96]} />
        <meshBasicMaterial color="#58b0ff" transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </>
  );
}

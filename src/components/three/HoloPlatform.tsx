import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { fx, uHolo } from "@/lib/avatarFx";

/** Height of the emitter's top face. The figure is projected from here upward. */
export const EMITTER_Y = 0.8;

const flatVert = /* glsl */ `
  varying vec2 vP;
  void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const dashFrag = /* glsl */ `
  uniform float uTime; uniform float uOpacity; uniform float uDash; uniform float uSpeed;
  varying vec2 vP;
  void main() {
    float a = atan(vP.y, vP.x) + uTime * uSpeed;
    float d = smoothstep(0.1, 0.5, sin(a * uDash));
    gl_FragColor = vec4(vec3(0.3, 0.78, 1.0) * 1.7, d * uOpacity);
  }
`;
const beamVert = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalMatrix * normal;
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;
const beamFrag = /* glsl */ `
  uniform float uOpacity; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    float g = pow(1.0 - vUv.y, 1.5);
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.2);
    float rays = 0.8 + 0.2 * sin(vUv.x * 120.0 + uTime * 0.6) * sin(vUv.x * 37.0 - uTime * 0.4);
    gl_FragColor = vec4(vec3(0.12, 0.55, 1.0), g * edge * rays * uOpacity * 0.32);
  }
`;

function DashRing({ y, inner, outer, dash, speed, opacity }: { y: number; inner: number; outer: number; dash: number; speed: number; opacity: number }) {
  const u = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: opacity }, uDash: { value: dash }, uSpeed: { value: speed } }), [opacity, dash, speed]);
  useFrame((s) => (u.uTime.value = s.clock.elapsedTime));
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]}>
      <ringGeometry args={[inner, outer, 128]} />
      <shaderMaterial vertexShader={flatVert} fragmentShader={dashFrag} uniforms={u} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
    </mesh>
  );
}

const metal = { color: "#0a0e17", metalness: 0.92, roughness: 0.22 } as const;

/**
 * A small future-tech projector pedestal. The hologram is "cast" from its lens:
 * a light cone rises from the emitter and the figure dissolves into it at the waist.
 */
export default function HoloPlatform() {
  const beam = useMemo(() => ({ uOpacity: { value: 0 }, uTime: { value: 0 } }), []);
  const glow = useRef<THREE.MeshBasicMaterial[]>([]);
  const spin = useRef<THREE.Group>(null);

  useFrame((s) => {
    const t = s.clock.elapsedTime;
    const on = 0.3 + 0.7 * uHolo.value;
    const appear = fx.introDone ? 1 : Math.min(1, Math.max(0, (fx.time - 0.8) / 1.5));
    const pulse = 0.88 + 0.12 * Math.sin(t * 2.4);
    beam.uOpacity.value = on * appear * pulse * (fx.mode === "intro" ? Math.min(1, 0.25 + fx.reveal * 3) : 1);
    beam.uTime.value = t;
    glow.current.forEach((m) => {
      if (m) m.opacity = (0.55 + 0.45 * pulse) * appear;
    });
    if (spin.current) spin.current.rotation.y = t * 0.25;
  });

  const g = (m: THREE.MeshBasicMaterial | null) => {
    if (m && !glow.current.includes(m)) glow.current.push(m);
  };

  return (
    <group>
      {/* base plate + tapered column */}
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.62, 0.7, 0.06, 64]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, EMITTER_Y / 2, 0]}>
        <cylinderGeometry args={[0.2, 0.34, EMITTER_Y - 0.06, 48]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      {/* glowing light strips up the column */}
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} position={[Math.sin((i * Math.PI) / 2) * 0.265, EMITTER_Y / 2, Math.cos((i * Math.PI) / 2) * 0.265]} rotation={[0, (i * Math.PI) / 2, 0]}>
          <boxGeometry args={[0.012, EMITTER_Y * 0.55, 0.01]} />
          <meshBasicMaterial ref={g} color="#5cc4ff" transparent toneMapped={false} />
        </mesh>
      ))}
      {/* emitter head */}
      <mesh position={[0, EMITTER_Y - 0.035, 0]}>
        <cylinderGeometry args={[0.38, 0.27, 0.07, 64]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0, EMITTER_Y + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.3, 64]} />
        <meshBasicMaterial ref={g} color="#7fd2ff" transparent toneMapped={false} />
      </mesh>
      <mesh position={[0, EMITTER_Y + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.345, 0.008, 12, 96]} />
        <meshBasicMaterial ref={g} color="#9fe0ff" transparent toneMapped={false} />
      </mesh>
      <group ref={spin}>
        <DashRing y={EMITTER_Y + 0.01} inner={0.38} outer={0.42} dash={24} speed={1.2} opacity={0.9} />
        <DashRing y={EMITTER_Y + 0.01} inner={0.48} outer={0.5} dash={52} speed={-0.7} opacity={0.65} />
      </group>
      {/* cone of light from the lens up to the figure */}
      <mesh position={[0, EMITTER_Y + 0.55, 0]}>
        <cylinderGeometry args={[0.7, 0.3, 1.1, 96, 1, true]} />
        <shaderMaterial vertexShader={beamVert} fragmentShader={beamFrag} uniforms={beam} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>
      {/* floor glow ring around the base */}
      <DashRing y={0.012} inner={0.95} outer={0.98} dash={80} speed={0.2} opacity={0.5} />
    </group>
  );
}

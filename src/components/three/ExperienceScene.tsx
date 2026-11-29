import { Suspense, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, MeshReflectorMaterial, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import Avatar from "./Avatar";
import AvatarParticles from "./AvatarParticles";
import HoloPlatform from "./HoloPlatform";
import DigitRain from "./DigitRain";
import TouchContact from "./TouchContact";
import { fx } from "@/lib/avatarFx";

import { scrollState } from "@/lib/scrollState";

// Cinematic close-up: chest-up framing on a longer lens, a slow push-in as you scroll, and a faint
// handheld drift. The emitter's glow stays just inside the bottom of the frame.
const SHOTS = [
  { pos: new THREE.Vector3(0.3, 1.34, 2.4), look: new THREE.Vector3(0, 1.31, 0) },
  { pos: new THREE.Vector3(0.18, 1.5, 1.7), look: new THREE.Vector3(0, 1.46, 0) },
  { pos: new THREE.Vector3(0.0, 1.64, 1.15), look: new THREE.Vector3(0, 1.6, 0) },
];
const FOV = 28;

const smooth = (t: number) => t * t * (3 - 2 * t);
const EAGLE_START = new THREE.Vector3(5.5, 11, 5.5);
const EAGLE_MID = new THREE.Vector3(-4, 4.2, 7);
const EAGLE_LOOK = new THREE.Vector3(0, 0.2, 0);

function CameraRig() {
  const { camera, pointer } = useThree();
  const pos = useRef(SHOTS[0].pos.clone());
  const look = useRef(SHOTS[0].look.clone());
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();

  useFrame((state, dt) => {
    if (fx.mode === "intro") {
      // eagle's-eye swoop: high overhead -> curved dive -> wide shot
      const u = fx.cameraT;
      const e = u * u * (3 - 2 * u);
      const P0 = EAGLE_START, P1 = EAGLE_MID, P2 = SHOTS[0].pos;
      const o = 1 - e;
      a.set(
        o * o * P0.x + 2 * o * e * P1.x + e * e * P2.x,
        o * o * P0.y + 2 * o * e * P1.y + e * e * P2.y,
        o * o * P0.z + 2 * o * e * P1.z + e * e * P2.z,
      );
      b.lerpVectors(EAGLE_LOOK, SHOTS[0].look, e);
      pos.current.copy(a);
      look.current.copy(b);
      camera.position.copy(a);
      camera.lookAt(b);
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = 58 - (58 - FOV) * e;
      cam.updateProjectionMatrix();
      return;
    }
    if ((camera as THREE.PerspectiveCamera).fov !== FOV) {
      (camera as THREE.PerspectiveCamera).fov = FOV;
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
    const p = THREE.MathUtils.clamp(scrollState.p, 0, 1) * (SHOTS.length - 1);
    const i = Math.min(Math.floor(p), SHOTS.length - 2);
    const t = smooth(p - i);
    a.lerpVectors(SHOTS[i].pos, SHOTS[i + 1].pos, t);
    b.lerpVectors(SHOTS[i].look, SHOTS[i + 1].look, t);
    // subtle mouse parallax + faint handheld drift
    const tt = state.clock.elapsedTime;
    a.x += pointer.x * 0.18 + Math.sin(tt * 0.31) * 0.025;
    a.y += pointer.y * 0.06 + Math.sin(tt * 0.23 + 1.3) * 0.012;
    a.z += Math.sin(tt * 0.17) * 0.02;
    const k = 1 - Math.exp(-dt * 4);
    pos.current.lerp(a, k);
    look.current.lerp(b, k);
    camera.position.copy(pos.current);
    camera.lookAt(look.current);
  });
  return null;
}

function Studio() {
  return (
    <>
      <color attach="background" args={["#05060a"]} />
      <fog attach="fog" args={["#05060a", 5, 14]} />

      {/* soft procedural environment (no network fetch) */}
      <Environment resolution={256} frames={1}>
        <group rotation={[0, 0.6, 0]}>
          <Lightformer form="rect" intensity={2.2} color="#9fc4ff" position={[-4, 3, 2]} scale={[5, 4, 1]} />
          <Lightformer form="rect" intensity={1.4} color="#ffd9b8" position={[4, 2, 3]} scale={[4, 3, 1]} />
          <Lightformer form="ring" intensity={1.2} color="#7a5cff" position={[0, 4, -4]} scale={4} />
        </group>
      </Environment>

      <ambientLight intensity={0.12} />
      <spotLight position={[2.6, 4.2, 3]} angle={0.45} penumbra={0.9} intensity={110} color="#ffe6cf" />
      <spotLight position={[-3, 3, -3]} angle={0.6} penumbra={1} intensity={45} color="#5f93ff" />
      <pointLight position={[0.3, 1.7, 1.6]} intensity={2.4} color="#ffffff" />
      {/* soft warm key from camera-left so the face has shape up close */}
      <spotLight position={[-1.4, 2.1, 2.6]} angle={0.5} penumbra={1} intensity={38} color="#ffe9d6" target-position={[0, 1.5, 0]} />

      {/* glossy dark floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[40, 40]} />
        <MeshReflectorMaterial
          blur={[300, 80]}
          resolution={512}
          mixBlur={1}
          mixStrength={40}
          roughness={0.9}
          depthScale={1}
          minDepthThreshold={0.4}
          maxDepthThreshold={1.4}
          color="#0a0c12"
          metalness={0.6}
          mirror={0}
        />
      </mesh>

      <Sparkles count={90} scale={[8, 5, 8]} size={2.2} speed={0.25} opacity={0.5} color="#8fb4ff" position={[0, 2, 0]} />
    </>
  );
}

export default function ExperienceScene({ lowPower }: { lowPower?: boolean }) {
  return (
    <Canvas
      dpr={lowPower ? 1 : [1, 1.75]}
      camera={{ position: [0.3, 1.34, 2.4], fov: 28, near: 0.05, far: 60 }}
      gl={{ antialias: !lowPower, powerPreference: "high-performance", preserveDrawingBuffer: import.meta.env.DEV, toneMapping: THREE.ACESFilmicToneMapping }}
    >
      <Suspense fallback={null}>
        <Studio />
        <Avatar />
        <AvatarParticles />
        <DigitRain />
        <HoloPlatform />
        <TouchContact />
        <CameraRig />
      </Suspense>
    </Canvas>
  );
}

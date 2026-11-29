import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { tickMouth, useSpeechState, type Viseme } from "@/lib/avatarSpeech";
import { fx, holoWeightFor, onceThisSession, patchReveal, useFx } from "@/lib/avatarFx";

export const MODEL_URL = "/models/venu.glb";

const VISEME_ORDER: Viseme[] = ["rest", "MM", "AA", "EE", "II", "OO", "FV", "CC"];
const MOUTH_BONES = ["Venu_jaw", "Venu_lip_upper", "Venu_lip_lower", "Venu_mouth_L", "Venu_mouth_R"];
const FPS = 24;

type Interp = { createInterpolant(): { evaluate(t: number): ArrayLike<number> } };

interface MouthPose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

/** Sample the one-pose-per-frame "Visemes" clip into absolute local poses per bone. */
function sampleVisemes(clip: THREE.AnimationClip) {
  const out: Record<string, MouthPose[]> = {};
  for (const bone of MOUTH_BONES) {
    const pt = clip.tracks.find((t) => t.name === `${bone}.position`);
    const qt = clip.tracks.find((t) => t.name === `${bone}.quaternion`);
    out[bone] = VISEME_ORDER.map((_, i) => {
      const time = i / FPS;
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      if (pt) pos.fromArray((pt as unknown as Interp).createInterpolant().evaluate(time) as number[]);
      if (qt) quat.fromArray((qt as unknown as Interp).createInterpolant().evaluate(time) as number[]);
      return { pos, quat };
    });
  }
  return out;
}

export default function Avatar() {
  const gltf = useGLTF(MODEL_URL);
  const root = useRef<THREE.Group>(null);
  const speech = useSpeechState();
  const { introDone } = useFx();

  const { scene, mixer, actions, bones, poses } = useMemo(() => {
    const scene = gltf.scene;
    const mixer = new THREE.AnimationMixer(scene);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of gltf.animations) {
      if (clip.name !== "Visemes") actions[clip.name] = mixer.clipAction(clip);
    }
    const bones: Record<string, THREE.Object3D> = {};
    for (const b of MOUTH_BONES) {
      const o = scene.getObjectByName(b);
      if (o) bones[b] = o;
    }
    const vis = gltf.animations.find((c) => c.name === "Visemes");
    const poses = vis ? sampleVisemes(vis) : {};
    scene.traverse((o) => {
      o.frustumCulled = false; // skinned bounds are unreliable after rescale
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mm) => {
          patchReveal(mm, holoWeightFor(m.name), /geo|Tie/i.test(m.name));
          const s = mm as THREE.MeshStandardMaterial;
          if (/Hair/i.test(m.name)) {
            s.side = THREE.DoubleSide;
            s.transparent = false;
          }
        });
      }
    });
    // meshes that feed the dust particles (weights = share of particles)
    fx.meshes = [];
    const want: [RegExp, number][] = [[/^rp_eric_rigged_001_geo$/, 0.52], [/^Venu_Head$/, 0.2], [/^HairMesh_main$/, 0.1], [/^Tie_(Blade|Knot)$/, 0.16], [/^HairMesh_ear$/, 0.02]];
    scene.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      const hit = want.find(([re]) => re.test(sm.name));
      if (hit) fx.meshes.push({ mesh: sm, weight: hit[1] });
    });
    return { scene, mixer, actions, bones, poses };
  }, [gltf]);

  // Normalise size: 1.8 m tall, feet on the floor
  useEffect(() => {
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const h = box.max.y - box.min.y;
    if (h > 0 && root.current) {
      const k = 1.8 / h;
      root.current.scale.setScalar(k);
      root.current.position.y = -box.min.y * k;
    }
  }, [scene]);

  // Intro wave, then idle loop
  useEffect(() => {
    const idle = actions.Idle;
    const wave = actions.Wave;
    idle?.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    if (wave && introDone) {
      wave.reset().setLoop(THREE.LoopOnce, 1);
      wave.clampWhenFinished = true;
      const t = setTimeout(() => {
        if (!onceThisSession("venu_waved")) return; // the wave is part of the intro: once per session
        idle?.crossFadeTo(wave, 0.4, false);
        wave.play();
      }, 300);
      const onDone = (e: { action: THREE.AnimationAction }) => {
        if (e.action === wave) {
          idle.reset().play();
          wave.crossFadeTo(idle, 0.5, false);
        }
      };
      mixer.addEventListener("finished", onDone as never);
      return () => {
        clearTimeout(t);
        mixer.removeEventListener("finished", onDone as never);
      };
    }
  }, [actions, mixer, introDone]);

  // Body language while speaking
  useEffect(() => {
    const g = actions.Gesture;
    const idle = actions.Idle;
    if (!g || !idle) return;
    if (speech.speaking) {
      g.reset().setLoop(THREE.LoopRepeat, Infinity);
      idle.crossFadeTo(g, 0.5, false);
      g.play();
    } else if (g.isRunning()) {
      g.crossFadeTo(idle.reset().play(), 0.8, false);
    }
  }, [speech.speaking, actions]);

  // Mouth blending state
  const weights = useRef<number[]>(VISEME_ORDER.map((_, i) => (i === 0 ? 1 : 0)));
  const tmpQ = useMemo(() => new THREE.Quaternion(), []);
  const accQ = useMemo(() => new THREE.Quaternion(), []);
  const accP = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, dt) => {
    mixer.update(dt);
    const target = VISEME_ORDER.indexOf(tickMouth(dt));
    const k = 1 - Math.exp(-dt * 22);
    let sum = 0;
    weights.current = weights.current.map((w, i) => {
      const nw = w + ((i === target ? 1 : 0) - w) * k;
      sum += nw;
      return nw;
    });
    for (const name of MOUTH_BONES) {
      const bone = bones[name];
      const ps = poses[name];
      if (!bone || !ps) continue;
      accP.set(0, 0, 0);
      accQ.set(0, 0, 0, 0);
      weights.current.forEach((w, i) => {
        const n = w / sum;
        accP.addScaledVector(ps[i].pos, n);
        tmpQ.copy(ps[i].quat);
        if (accQ.dot(tmpQ) < 0) tmpQ.set(-tmpQ.x, -tmpQ.y, -tmpQ.z, -tmpQ.w);
        accQ.set(accQ.x + tmpQ.x * n, accQ.y + tmpQ.y * n, accQ.z + tmpQ.z * n, accQ.w + tmpQ.w * n);
      });
      bone.position.copy(accP);
      bone.quaternion.copy(accQ.normalize());
    }
  });

  return (
    <group ref={root}>
      <primitive object={scene} />
    </group>
  );
}

useGLTF.preload(MODEL_URL);

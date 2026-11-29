import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { fx } from "@/lib/avatarFx";
import { glyphTexture } from "@/lib/glyphs";

const COUNT = 1700;
const HEIGHT = 6.5;

const vert = /* glsl */ `
  attribute float aSpeed;
  attribute float aSeed;
  uniform float uTime;
  uniform float uPx;
  varying float vA;
  varying float vG;
  void main() {
    vec3 p = position;
    p.y = mod(p.y - uTime * aSpeed, ${HEIGHT.toFixed(1)});
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vG = step(0.5, fract(aSeed * 9.31));
    float edge = smoothstep(0.0, 0.7, p.y) * (1.0 - smoothstep(${(HEIGHT - 1).toFixed(1)}, ${HEIGHT.toFixed(1)}, p.y));
    vA = edge * (0.35 + 0.65 * fract(aSeed * 5.17));
    gl_PointSize = clamp(uPx * 0.07 * (0.7 + aSeed * 0.7) / max(0.5, -mv.z), 9.0, 30.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const frag = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uAlpha;
  varying float vA;
  varying float vG;
  void main() {
    vec2 uv = vec2((gl_PointCoord.x + vG) * 0.5, 1.0 - gl_PointCoord.y);
    float a = texture2D(uTex, uv).a;
    if (a < 0.06) discard;
    gl_FragColor = vec4(vec3(0.15, 0.6, 1.0) * 1.4, a * vA * uAlpha);
  }
`;

/** Falling binary digits behind the figure while it is being constructed. */
export default function DigitRain() {
  const { gl, camera } = useThree();
  const ref = useRef<THREE.Points>(null);

  const { pos, speed, seed } = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    const speed = new Float32Array(COUNT);
    const seed = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 10;
      pos[i * 3 + 1] = Math.random() * HEIGHT;
      pos[i * 3 + 2] = -4.5 + Math.random() * 4.6; // mostly behind the figure
      speed[i] = 0.5 + Math.random() * 1.8;
      seed[i] = Math.random();
    }
    return { pos, speed, seed };
  }, []);

  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPx: { value: 1 }, uAlpha: { value: 0 }, uTex: { value: glyphTexture() } }), []);

  useFrame((state) => {
    const intro = fx.mode === "intro";
    // fades in with the dust, fades out as the figure is revealed
    const inA = Math.min(1, Math.max(0, (fx.time - 0.2) / 1.2));
    const outA = 1 - Math.min(1, Math.max(0, (fx.reveal - 0.15) / 0.85));
    uniforms.uAlpha.value = intro ? inA * outA : 0;
    if (ref.current) ref.current.visible = intro;
    if (!intro) return;
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uPx.value = gl.domElement.height / (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360));
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" array={pos} count={COUNT} itemSize={3} />
        <bufferAttribute attach="attributes-aSpeed" array={speed} count={COUNT} itemSize={1} />
        <bufferAttribute attach="attributes-aSeed" array={seed} count={COUNT} itemSize={1} />
      </bufferGeometry>
      <shaderMaterial vertexShader={vert} fragmentShader={frag} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

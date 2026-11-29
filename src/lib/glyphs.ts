import * as THREE from "three";

/** Atlas with a "0" (left half) and a "1" (right half), alpha only. Shared by the digit particles. */
let tex: THREE.CanvasTexture | null = null;
export function glyphTexture() {
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 128, 64);
  g.fillStyle = "#fff";
  g.font = "bold 54px ui-monospace, Menlo, Consolas, monospace";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("0", 32, 34);
  g.fillText("1", 96, 34);
  tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

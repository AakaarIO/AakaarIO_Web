// Fewer things to draw. A mascot is put together from 30 to 70 small meshes, but
// most never move by themselves: a shoe's four parts always move with the leg.
// This joins the ones that share a moving part and a material into one mesh.
// The mascot looks and moves exactly as before.
//
// The rig (components/mascots) only moves or hides what it keeps a handle on, so
// anything that can be reached from the mascot's own fields is left alone.
//
// All or nothing: if it throws, the mascot has not been touched.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function handles(mascot) {
  const held = new Set();
  const seen = new Set();
  const queue = Object.values(mascot);
  while (queue.length) {
    const x = queue.pop();
    if (!x || typeof x !== 'object' || seen.has(x)) continue;
    seen.add(x);
    if (x.isObject3D) {
      held.add(x);
      queue.push(...Object.values(x.userData));
    } else if (!x.isMaterial && !x.isBufferGeometry && !x.isTexture) {
      queue.push(...Object.values(x));
    }
  }
  return held;
}

export function lighten(mascot) {
  const held = handles(mascot);
  const sets = new Map(); // moving part and material → its meshes
  mascot.root.traverse((mesh) => {
    const { material, geometry } = mesh;
    if (!mesh.isMesh || held.has(mesh) || !mesh.visible || mesh.children.length) return;
    if (material.transparent || material.map || !geometry.attributes.normal) return;
    // where it sits, seen from the nearest part that moves
    mesh.updateMatrix();
    const matrix = mesh.matrix.clone();
    let part = mesh.parent;
    while (!held.has(part)) {
      if (!part.visible) return;
      part.updateMatrix();
      matrix.premultiply(part.matrix);
      part = part.parent;
    }
    if (matrix.determinant() < 0) return; // mirrored: its faces would turn inside out
    const key = `${part.id} ${material.id}`;
    if (!sets.has(key)) sets.set(key, { part, material, meshes: [] });
    sets.get(key).meshes.push({ mesh, matrix });
  });

  const swaps = [];
  for (const { part, material, meshes } of sets.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map(({ mesh, matrix }) => {
      const { attributes, index } = mesh.geometry;
      const copy = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', material.vertexColors && 'color'].filter(Boolean)) {
        copy.setAttribute(name, attributes[name].clone());
      }
      copy.setIndex(index ? index.clone() : Array.from({ length: attributes.position.count }, (_, i) => i));
      return copy.applyMatrix4(matrix);
    });
    const joined = mergeGeometries(geometries);
    if (!joined) continue; // parts that don't go together stay as they are
    swaps.push({ part, meshes, whole: new THREE.Mesh(joined, material) });
  }
  for (const { part, meshes, whole } of swaps) {
    for (const { mesh } of meshes) mesh.removeFromParent();
    part.add(whole);
  }
}

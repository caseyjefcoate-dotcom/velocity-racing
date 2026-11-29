import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BASE = import.meta.env.BASE_URL;
let loader: GLTFLoader | null = null;
let ktx2: KTX2Loader | null = null;

/**
 * One shared GLTF loader that understands compressed assets: meshopt geometry
 * and KTX2 / Basis textures (transcoded to whatever the GPU supports, so
 * texture memory stays low on Chromebooks and phones).
 */
export function configureLoaders(renderer: THREE.WebGLRenderer) {
  ktx2 = new KTX2Loader().setTranscoderPath(`${BASE}libs/basis/`).detectSupport(renderer);
  loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
}

export function gltfLoader(): GLTFLoader {
  if (!loader) loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/** A static prop flattened to (geometry, material) parts with transforms baked in. */
export interface PropParts {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material; name: string }[];
  size: THREE.Vector3;
}

/** Bakes every mesh of a loaded scene into world-space parts shared by all instances. */
export function flattenProp(scene: THREE.Object3D): PropParts {
  scene.updateMatrixWorld(true);
  const parts: PropParts['parts'] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    g.computeBoundingSphere();
    // shared across worlds: world disposal must not free it
    g.userData.shared = true;
    parts.push({ geometry: g, material: m.material as THREE.Material, name: m.name });
  });
  const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
  return { parts, size };
}

export interface TrackProps {
  startLights: THREE.Group | null;
  flag: PropParts | null;
  tyreBarrier: PropParts | null;
  kerb: PropParts | null;
}

let props: Promise<TrackProps> | null = null;

/** Loads (once) the circuit props. Any that fail fall back to the procedural versions. */
export function loadTrackProps(): Promise<TrackProps> {
  if (props) return props;
  const get = (f: string) =>
    gltfLoader()
      .loadAsync(`${BASE}models/props/${f}`)
      .then((g) => g.scene)
      .catch((err) => {
        console.warn(`Prop ${f} failed to load; using the built-in version`, err);
        return null;
      });
  props = Promise.all([get('start-lights.glb'), get('chequered-flag.glb'), get('tyre-barrier.glb'), get('race-kerb.glb')]).then(([lights, flag, tyres, kerb]) => {
    // the gantry is cloned per world: mark its geometry as shared so worlds don't free it
    lights?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.userData.shared = true;
    });
    return {
    startLights: lights,
    flag: flag ? flattenProp(flag) : null,
    tyreBarrier: tyres ? flattenProp(tyres) : null,
    kerb: kerb ? flattenProp(kerb) : null,
    };
  });
  return props;
}

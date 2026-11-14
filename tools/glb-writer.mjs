// Minimal, dependency-free GLB (binary glTF 2.0) writer for three.js BufferGeometry.
// Supports: node hierarchy with translation, meshes with multiple primitives,
// POSITION / NORMAL / TEXCOORD_0 attributes, uint16/uint32 indices, PBR materials.

const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;

export function writeGLB({ scenes, materials }) {
  const json = {
    asset: { version: '2.0', generator: 'VELOCITY asset tool' },
    scene: 0,
    scenes: [],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [{ byteLength: 0 }],
  };
  const chunks = [];
  let byteOffset = 0;

  const materialIndex = new Map();
  for (const [name, m] of Object.entries(materials)) {
    materialIndex.set(name, json.materials.length);
    const mat = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [...m.color, 1],
        metallicFactor: m.metallic ?? 0,
        roughnessFactor: m.roughness ?? 0.5,
      },
    };
    if (m.emissive) mat.emissiveFactor = m.emissive;
    if (m.doubleSided) mat.doubleSided = true;
    json.materials.push(mat);
  }

  function pushData(typed, target) {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    const view = { buffer: 0, byteOffset, byteLength: bytes.byteLength };
    if (target) view.target = target;
    json.bufferViews.push(view);
    chunks.push(bytes);
    if (pad) chunks.push(new Uint8Array(pad));
    byteOffset += bytes.byteLength + pad;
    return json.bufferViews.length - 1;
  }

  function addAccessor(attr, type, withBounds) {
    const arr = new Float32Array(attr.array);
    const view = pushData(arr, ARRAY_BUFFER);
    const acc = { bufferView: view, componentType: FLOAT, count: attr.count, type };
    if (withBounds) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < attr.count; i++) {
        for (let k = 0; k < 3; k++) {
          const v = arr[i * 3 + k];
          if (v < min[k]) min[k] = v;
          if (v > max[k]) max[k] = v;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    json.accessors.push(acc);
    return json.accessors.length - 1;
  }

  function addIndices(index, vertexCount) {
    const big = vertexCount > 65535;
    const arr = big ? new Uint32Array(index.array) : new Uint16Array(index.array);
    const view = pushData(arr, ELEMENT_ARRAY_BUFFER);
    json.accessors.push({
      bufferView: view,
      componentType: big ? UNSIGNED_INT : UNSIGNED_SHORT,
      count: index.count,
      type: 'SCALAR',
    });
    return json.accessors.length - 1;
  }

  function addNode(node) {
    const out = { name: node.name };
    if (node.translation) out.translation = node.translation;
    if (node.primitives && node.primitives.length) {
      const mesh = { name: node.name, primitives: [] };
      for (const p of node.primitives) {
        const g = p.geometry;
        const attributes = {
          POSITION: addAccessor(g.attributes.position, 'VEC3', true),
          NORMAL: addAccessor(g.attributes.normal, 'VEC3', false),
        };
        if (g.attributes.uv) attributes.TEXCOORD_0 = addAccessor(g.attributes.uv, 'VEC2', false);
        const prim = { attributes, material: materialIndex.get(p.material) };
        if (prim.material === undefined) throw new Error('Unknown material ' + p.material);
        if (g.index) prim.indices = addIndices(g.index, g.attributes.position.count);
        mesh.primitives.push(prim);
      }
      json.meshes.push(mesh);
      out.mesh = json.meshes.length - 1;
    }
    const idx = json.nodes.length;
    json.nodes.push(out);
    if (node.children && node.children.length) {
      out.children = node.children.map(addNode);
    }
    return idx;
  }

  const rootIndices = scenes.map(addNode);
  json.scenes.push({ nodes: rootIndices });
  json.buffers[0].byteLength = byteOffset;

  // Assemble GLB
  const jsonText = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonText.byteLength % 4)) % 4;
  const jsonChunkLen = jsonText.byteLength + jsonPad;
  const binChunkLen = byteOffset;
  const total = 12 + 8 + jsonChunkLen + 8 + binChunkLen;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonText, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonText.byteLength + i] = 0x20;
  let o = 20 + jsonChunkLen;
  dv.setUint32(o, binChunkLen, true);
  dv.setUint32(o + 4, 0x004e4942, true); // 'BIN\0'
  o += 8;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

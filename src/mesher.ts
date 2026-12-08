import * as THREE from 'three';
import { AIR, BLOCKS, faceVisible, Bucket } from './blocks';
import { World, HEIGHT } from './world';
import { Atlas } from './textures';

const CHUNK = 16;

interface Face {
  dir: [number, number, number];
  corners: Array<{ pos: [number, number, number]; uv: [number, number] }>;
  shade: number;
  pick: 'top' | 'bottom' | 'side';
}

// Counter-clockwise quads, two triangles each (a, a+1, a+2, a+2, a+1, a+3)
const FACES: Face[] = [
  { dir: [-1, 0, 0], shade: 0.9, pick: 'side', corners: [
    { pos: [0, 1, 0], uv: [0, 1] }, { pos: [0, 0, 0], uv: [0, 0] },
    { pos: [0, 1, 1], uv: [1, 1] }, { pos: [0, 0, 1], uv: [1, 0] } ] },
  { dir: [1, 0, 0], shade: 0.9, pick: 'side', corners: [
    { pos: [1, 1, 1], uv: [0, 1] }, { pos: [1, 0, 1], uv: [0, 0] },
    { pos: [1, 1, 0], uv: [1, 1] }, { pos: [1, 0, 0], uv: [1, 0] } ] },
  { dir: [0, -1, 0], shade: 0.7, pick: 'bottom', corners: [
    { pos: [1, 0, 1], uv: [1, 0] }, { pos: [0, 0, 1], uv: [0, 0] },
    { pos: [1, 0, 0], uv: [1, 1] }, { pos: [0, 0, 0], uv: [0, 1] } ] },
  { dir: [0, 1, 0], shade: 1.0, pick: 'top', corners: [
    { pos: [0, 1, 1], uv: [1, 1] }, { pos: [1, 1, 1], uv: [0, 1] },
    { pos: [0, 1, 0], uv: [1, 0] }, { pos: [1, 1, 0], uv: [0, 0] } ] },
  { dir: [0, 0, -1], shade: 0.85, pick: 'side', corners: [
    { pos: [1, 0, 0], uv: [0, 0] }, { pos: [0, 0, 0], uv: [1, 0] },
    { pos: [1, 1, 0], uv: [0, 1] }, { pos: [0, 1, 0], uv: [1, 1] } ] },
  { dir: [0, 0, 1], shade: 0.85, pick: 'side', corners: [
    { pos: [0, 0, 1], uv: [0, 0] }, { pos: [1, 0, 1], uv: [1, 0] },
    { pos: [0, 1, 1], uv: [0, 1] }, { pos: [1, 1, 1], uv: [1, 1] } ] },
];

const BUCKETS: Bucket[] = ['opaque', 'glass', 'glow', 'cutout'];

/** Shared clock for the breeze (seconds); main bumps it every frame. */
export const windTime = { value: 0 };

// which blocks darken their neighbors' corners (smooth "ambient occlusion")
const OCCLUDES = new Uint8Array(256);
for (const def of BLOCKS) {
  if (def.id === AIR || def.shape === 'cross' || def.decor) continue;
  if ((def.height ?? 1) < 1 || def.bucket === 'glass' || def.bucket === 'glow') continue;
  OCCLUDES[def.id] = 1;
}
const AO_LEVELS = [0.52, 0.7, 0.85, 1.0];

// living green things get a gentle patchy color drift, like real meadows
const LEAF_ID = 7, BUSH_ID = 19, VINE_ID = 16, MEADOW_ID = 1;
const GREENS = new Set([LEAF_ID, BUSH_ID, VINE_ID, 15, 49]);
// sway weight per block: grass and flowers bend at the tip, vines at the bottom, leaves shimmer
const SWAY_TOP = new Set([15, 17, 46, 47, 48, 49]);

function hash2(x: number, z: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
/** lush deep green ↔ warm sunny green, drifting across the land */
function greenTint(x: number, z: number): [number, number, number] {
  const n = vnoise(x / 18, z / 18) * 0.75 + vnoise(x / 5, z / 5) * 0.25;
  return [0.84 + n * 0.26, 0.97 + n * 0.06, 0.8 + n * 0.08];
}

// two crossed quads for grass tufts and vines, same vertex order as FACES
const CROSS_PLANES: Array<Array<{ pos: [number, number, number]; uv: [number, number] }>> = [
  [
    { pos: [0, 1, 0], uv: [0, 1] }, { pos: [0, 0, 0], uv: [0, 0] },
    { pos: [1, 1, 1], uv: [1, 1] }, { pos: [1, 0, 1], uv: [1, 0] },
  ],
  [
    { pos: [1, 1, 0], uv: [0, 1] }, { pos: [1, 0, 0], uv: [0, 0] },
    { pos: [0, 1, 1], uv: [1, 1] }, { pos: [0, 0, 1], uv: [1, 0] },
  ],
];

/**
 * Rebuilds chunk meshes from the voxel data. Only faces touching air or
 * see-through blocks are emitted, bucketed into three materials:
 * opaque (lit), glass (translucent), glow (unlit, so it looks bright).
 */
export class VoxelRenderer {
  private materials: Record<Bucket, THREE.Material>;
  private meshes = new Map<string, THREE.Mesh[]>();

  constructor(private world: World, private scene: THREE.Scene, private atlas: Atlas) {
    const map = atlas.texture;
    const cutout = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
    // a soft breeze: plants bend, leaves shimmer (world-space phase, so shared corners move together)
    cutout.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = windTime;
      shader.vertexShader = 'attribute float sway;\nuniform float uWind;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float ph = position.x * 0.31 + position.z * 0.23;
          float gust = 0.65 + 0.35 * sin(uWind * 0.37 + position.x * 0.05);
          float w = (sin(uWind * 1.7 + ph) * 0.7 + sin(uWind * 2.9 + ph * 1.9) * 0.3) * gust;
          transformed.x += w * 0.085 * sway;
          transformed.z += w * 0.06 * sway;
          transformed.y += abs(w) * -0.015 * sway;
        }`,
      );
    };
    this.materials = {
      opaque: new THREE.MeshLambertMaterial({ map, vertexColors: true }),
      glass: new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false }),
      glow: new THREE.MeshBasicMaterial({ map }),
      cutout,
    };
  }

  /** How far (in chunks) the world is built around the player. */
  viewRadius = 8;

  private lastCx = NaN;
  private lastCz = NaN;
  private queue: Array<[number, number]> = [];
  private queued = new Set<string>();

  private chunksX(): number {
    return Math.ceil(this.world.sizeX / CHUNK);
  }

  private chunksZ(): number {
    return Math.ceil(this.world.sizeZ / CHUNK);
  }

  /** Swap to a different world (realm), even one of a different size. */
  setWorld(world: World, px: number, pz: number): void {
    for (const meshes of this.meshes.values()) {
      for (const mesh of meshes) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
      }
    }
    this.meshes.clear();
    this.queue.length = 0;
    this.queued.clear();
    this.lastCx = NaN;
    this.lastCz = NaN;
    this.world = world;
    this.update(px, pz, 81); // build the whole nearby area right away
  }

  /**
   * Streams chunks around the player: big worlds are never fully meshed,
   * just the part you can see. Call every frame; `budget` chunks are built
   * per call (nearest first), and far-away chunks are dropped.
   */
  update(px: number, pz: number, budget = 3): void {
    const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
    const R = this.viewRadius;

    if (ccx !== this.lastCx || ccz !== this.lastCz) {
      this.lastCx = ccx;
      this.lastCz = ccz;

      const wanted: Array<[number, number, number]> = [];
      for (let cx = Math.max(0, ccx - R); cx <= Math.min(this.chunksX() - 1, ccx + R); cx++) {
        for (let cz = Math.max(0, ccz - R); cz <= Math.min(this.chunksZ() - 1, ccz + R); cz++) {
          const key = `${cx},${cz}`;
          if (this.meshes.has(key) || this.queued.has(key)) continue;
          wanted.push([cx, cz, Math.max(Math.abs(cx - ccx), Math.abs(cz - ccz))]);
        }
      }
      wanted.sort((a, b) => a[2] - b[2]);
      for (const [cx, cz] of wanted) {
        this.queue.push([cx, cz]);
        this.queued.add(`${cx},${cz}`);
      }

      // forget chunks far behind us
      for (const [key, meshes] of this.meshes) {
        const [cx, cz] = key.split(',').map(Number);
        if (Math.max(Math.abs(cx - ccx), Math.abs(cz - ccz)) > R + 2) {
          for (const mesh of meshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
          }
          this.meshes.delete(key);
        }
      }
    }

    for (let i = 0; i < budget && this.queue.length > 0; ) {
      const [cx, cz] = this.queue.shift()!;
      this.queued.delete(`${cx},${cz}`);
      if (Math.max(Math.abs(cx - this.lastCx), Math.abs(cz - this.lastCz)) > R) continue; // drifted away
      this.buildChunk(cx, cz);
      i++;
    }
  }

  /** Rebuild the chunk containing an edited block, plus built neighbors on a border. */
  blockChanged(x: number, z: number): void {
    const dirty = new Set<string>();
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    dirty.add(`${cx},${cz}`);
    if (x % CHUNK === 0 && cx > 0) dirty.add(`${cx - 1},${cz}`);
    if (x % CHUNK === CHUNK - 1 && cx < this.chunksX() - 1) dirty.add(`${cx + 1},${cz}`);
    if (z % CHUNK === 0 && cz > 0) dirty.add(`${cx},${cz - 1}`);
    if (z % CHUNK === CHUNK - 1 && cz < this.chunksZ() - 1) dirty.add(`${cx},${cz + 1}`);
    for (const key of dirty) {
      if (!this.meshes.has(key)) continue; // not built; it'll mesh correctly when streamed in
      const [a, b] = key.split(',').map(Number);
      this.buildChunk(a, b);
    }
  }

  private buildChunk(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    for (const old of this.meshes.get(key) ?? []) {
      this.scene.remove(old);
      old.geometry.dispose();
    }

    type Buf = { pos: number[]; norm: number[]; uv: number[]; col: number[]; sway: number[]; idx: number[] };
    const mk = (): Buf => ({ pos: [], norm: [], uv: [], col: [], sway: [], idx: [] });
    const bufs: Record<Bucket, Buf> = { opaque: mk(), glass: mk(), glow: mk(), cutout: mk() };
    const w = this.world;
    const occ = (ox: number, oy: number, oz: number) => OCCLUDES[w.get(ox, oy, oz)];
    const ao = [0, 0, 0, 0];

    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const x1 = Math.min(x0 + CHUNK, this.world.sizeX);
    const z1 = Math.min(z0 + CHUNK, this.world.sizeZ);
    for (let x = x0; x < x1; x++) {
      for (let z = z0; z < z1; z++) {
        for (let y = 0; y < HEIGHT; y++) {
          const id = this.world.get(x, y, z);
          if (id === AIR) continue;
          const def = BLOCKS[id];
          const buf = bufs[def.bucket];

          if (def.shape === 'cross') {
            const { u0, v0, u1, v1 } = this.atlas.uv(def.tiles.side);
            const green = GREENS.has(id);
            // a little jitter so meadows don't look planted in rows
            const jx = (hash2(x, z * 7 + y) - 0.5) * 0.3, jz = (hash2(x * 3 + y, z) - 0.5) * 0.3;
            for (const plane of CROSS_PLANES) {
              const base = buf.pos.length / 3;
              for (const corner of plane) {
                const vx = x + corner.pos[0] + jx, vz = z + corner.pos[2] + jz;
                buf.pos.push(vx, y + corner.pos[1], vz);
                buf.norm.push(0, 1, 0);
                buf.uv.push(u0 + (u1 - u0) * corner.uv[0], v0 + (v1 - v0) * corner.uv[1]);
                // plants are darker near the soil, sunlit at the tips
                const grounded = id === VINE_ID ? 1 : corner.pos[1] === 0 ? 0.8 : 1.08;
                if (green) {
                  const t = greenTint(vx, vz);
                  buf.col.push(t[0] * grounded, t[1] * grounded, t[2] * grounded);
                } else {
                  buf.col.push(grounded, grounded, grounded);
                }
                const sway = SWAY_TOP.has(id) ? corner.pos[1] : id === VINE_ID ? 1 - corner.pos[1] : 0;
                buf.sway.push(sway);
              }
              buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
            }
            continue;
          }

          const height = def.height ?? 1;
          const yOff = def.anchor === 'top' ? 1 - height : 0; // ceiling fans hang down
          for (const face of FACES) {
            const neighbor = this.world.get(x + face.dir[0], y + face.dir[1], z + face.dir[2]);
            // low furniture (beds, chairs) always shows its top and sides
            if (!faceVisible(id, neighbor) && !(height < 1 && face.dir[1] >= 0)) continue;

            const tile = def.tiles[face.pick];
            const { u0, v0, u1, v1 } = this.atlas.uv(tile);
            const base = buf.pos.length / 3;
            const [nx, ny, nz] = face.dir;
            const green = GREENS.has(id) || (id === MEADOW_ID && face.pick === 'top');
            const leafSway = id === LEAF_ID ? 0.45 : 0;
            face.corners.forEach((corner, ci) => {
              // smooth lighting: count solid neighbors around this corner, in front of the face
              const sx = corner.pos[0] ? 1 : -1, sy = corner.pos[1] ? 1 : -1, sz = corner.pos[2] ? 1 : -1;
              const fx = x + nx, fy = y + ny, fz = z + nz;
              let s1: number, s2: number, c: number;
              if (nx !== 0) {
                s1 = occ(fx, fy + sy, fz); s2 = occ(fx, fy, fz + sz); c = occ(fx, fy + sy, fz + sz);
              } else if (ny !== 0) {
                s1 = occ(fx + sx, fy, fz); s2 = occ(fx, fy, fz + sz); c = occ(fx + sx, fy, fz + sz);
              } else {
                s1 = occ(fx + sx, fy, fz); s2 = occ(fx, fy + sy, fz); c = occ(fx + sx, fy + sy, fz);
              }
              ao[ci] = s1 && s2 ? 0 : 3 - (s1 + s2 + c);
              const k = face.shade * AO_LEVELS[ao[ci]];
              const vx = x + corner.pos[0], vy = y + yOff + corner.pos[1] * height, vz = z + corner.pos[2];
              buf.pos.push(vx, vy, vz);
              buf.norm.push(nx, ny, nz);
              buf.uv.push(u0 + (u1 - u0) * corner.uv[0], v0 + (v1 - v0) * corner.uv[1]);
              if (green) {
                const t = greenTint(vx, vz);
                buf.col.push(t[0] * k, t[1] * k, t[2] * k);
              } else {
                buf.col.push(k, k, k);
              }
              buf.sway.push(leafSway);
            });
            // split the quad along the brighter diagonal so shading stays smooth
            if (ao[0] + ao[3] > ao[1] + ao[2]) {
              buf.idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
            } else {
              buf.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
            }
          }
        }
      }
    }

    const created: THREE.Mesh[] = [];
    for (const bucket of BUCKETS) {
      const buf = bufs[bucket];
      if (buf.idx.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      geo.setAttribute('sway', new THREE.Float32BufferAttribute(buf.sway, 1));
      geo.setIndex(buf.idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.materials[bucket]);
      // solid things cast soft sun shadows; water and glow stay luminous
      mesh.castShadow = bucket === 'opaque' || bucket === 'cutout';
      mesh.receiveShadow = bucket !== 'glow';
      mesh.userData.chunk = true;
      this.scene.add(mesh);
      created.push(mesh);
    }
    this.meshes.set(key, created);
  }
}

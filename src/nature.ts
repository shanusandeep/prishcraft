import * as THREE from 'three';
import { World } from './world';

// Little bits of life around the player: butterflies by day, fireflies after
// dusk, and warm pollen drifting through the sunlight. Everything lives in a
// small bubble around you and quietly respawns, so it costs almost nothing.

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wingTexture(color: string, edge: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.ellipse(8, 6, 7, 5.5, 0, 0, Math.PI * 2);
  ctx.ellipse(7, 12, 4.5, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(8, 6, 5.2, 3.8, 0, 0, Math.PI * 2);
  ctx.ellipse(7, 12, 3, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(11, 4, 1, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const BUTTERFLY_LOOKS: Array<[string, string]> = [
  ['#f08c2a', '#3a2614'], // monarch
  ['#f6f2e4', '#8a8a80'], // cabbage white
  ['#6aa8f0', '#1e3a66'], // blue
  ['#f2d24a', '#5a4a1a'], // brimstone
];

interface Butterfly {
  group: THREE.Group;
  left: THREE.Mesh;
  right: THREE.Mesh;
  vel: THREE.Vector3;
  target: THREE.Vector3;
  flap: number;
  retarget: number;
}

export class Ambient {
  private butterflies: Butterfly[] = [];
  private fireflies: THREE.Points;
  private fireflyPhase: Float32Array;
  private fireflyVel: Float32Array;
  private motes: THREE.Points;
  private moteVel: Float32Array;
  private time = 0;

  constructor(scene: THREE.Scene, lowPower: boolean) {
    const glow = glowTexture();

    // butterflies: two flapping wings on a tiny body
    const wingGeo = new THREE.PlaneGeometry(0.26, 0.26);
    wingGeo.translate(0.13, 0, 0); // hinge at the body
    for (let i = 0; i < (lowPower ? 4 : 7); i++) {
      const [color, edge] = BUTTERFLY_LOOKS[i % BUTTERFLY_LOOKS.length];
      const mat = new THREE.MeshLambertMaterial({
        map: wingTexture(color, edge), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
      });
      const right = new THREE.Mesh(wingGeo, mat);
      const left = new THREE.Mesh(wingGeo, mat);
      left.scale.x = -1;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), new THREE.MeshLambertMaterial({ color: 0x2a2018 }));
      const group = new THREE.Group();
      group.add(left, right, body);
      group.visible = false;
      group.userData.noShadow = true;
      scene.add(group);
      this.butterflies.push({
        group, left, right,
        vel: new THREE.Vector3(), target: new THREE.Vector3(),
        flap: Math.random() * 10, retarget: 0,
      });
    }

    // fireflies: soft additive glows that blink slowly
    const nFly = lowPower ? 24 : 44;
    const flyGeo = new THREE.BufferGeometry();
    flyGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(nFly * 3), 3));
    flyGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(nFly * 3), 3));
    this.fireflies = new THREE.Points(flyGeo, new THREE.PointsMaterial({
      size: 0.34, map: glow, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    }));
    this.fireflies.frustumCulled = false;
    this.fireflyPhase = new Float32Array(nFly).map(() => Math.random() * 100);
    this.fireflyVel = new Float32Array(nFly * 3);
    this.fireflies.userData.fresh = true;
    scene.add(this.fireflies);

    // pollen and dust motes catching the sunlight
    const nMote = lowPower ? 60 : 120;
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(nMote * 3), 3));
    this.motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({
      size: 0.06, map: glow, color: 0xffe2a0, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    this.motes.frustumCulled = false;
    this.moteVel = new Float32Array(nMote * 3);
    this.motes.userData.fresh = true;
    scene.add(this.motes);
  }

  /**
   * daylight: 0 night … 1 day. outdoors: false in realms where wildlife
   * shouldn't wander (the shadow realm).
   */
  update(dt: number, world: World, center: THREE.Vector3, daylight: number, outdoors: boolean): void {
    this.time += dt;
    const day = outdoors ? THREE.MathUtils.smoothstep(daylight, 0.35, 0.7) : 0;
    const night = outdoors ? 1 - THREE.MathUtils.smoothstep(daylight, 0.12, 0.35) : 0;
    this.updateButterflies(dt, world, center, day);
    this.updateFireflies(dt, world, center, night);
    this.updateMotes(dt, center, day);
  }

  private groundAt(world: World, x: number, z: number, near: number): number {
    // find the ground near the player's height (not a far-off rooftop or canopy top)
    const ix = Math.floor(x), iz = Math.floor(z);
    for (let y = Math.min(62, Math.floor(near) + 6); y > 0; y--) {
      const id = world.get(ix, y, iz);
      if (id !== 0 && id !== 5 && id !== 15 && id !== 46 && id !== 47 && id !== 48 && id !== 49) return y + 1;
    }
    return near;
  }

  private updateButterflies(dt: number, world: World, c: THREE.Vector3, day: number): void {
    for (const b of this.butterflies) {
      const g = b.group;
      if (day < 0.5) {
        g.visible = false;
        continue;
      }
      if (!g.visible || g.position.distanceTo(c) > 26) {
        // flutter in from somewhere nearby
        const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 12;
        const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        g.position.set(x, this.groundAt(world, x, z, c.y) + 1 + Math.random() * 1.5, z);
        g.visible = true;
        b.retarget = 0;
      }
      b.retarget -= dt;
      if (b.retarget <= 0) {
        b.retarget = 1.5 + Math.random() * 3;
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 6;
        const x = g.position.x + Math.cos(a) * r, z = g.position.z + Math.sin(a) * r;
        b.target.set(x, this.groundAt(world, x, z, c.y) + 0.6 + Math.random() * 2, z);
      }
      // lazy, loopy steering with a little bob
      const desired = b.target.clone().sub(g.position).setLength(1.4);
      desired.y += Math.sin(this.time * 3 + b.flap) * 0.8;
      b.vel.lerp(desired, Math.min(1, dt * 1.5));
      g.position.addScaledVector(b.vel, dt);
      if (b.vel.lengthSq() > 0.01) g.rotation.y = Math.atan2(b.vel.x, b.vel.z);
      b.flap += dt * 14;
      const open = Math.sin(b.flap) * 1.1 + 0.2;
      b.right.rotation.z = open;
      b.left.rotation.z = -open;
    }
  }

  private updateFireflies(dt: number, world: World, c: THREE.Vector3, night: number): void {
    const pos = this.fireflies.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.fireflies.geometry.getAttribute('color') as THREE.BufferAttribute;
    this.fireflies.visible = night > 0.02;
    if (!this.fireflies.visible) {
      this.fireflies.userData.fresh = true;
      return;
    }
    const n = pos.count;
    for (let i = 0; i < n; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (this.fireflies.userData.fresh || Math.hypot(x - c.x, z - c.z) > 22) {
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 17;
        x = c.x + Math.cos(a) * r;
        z = c.z + Math.sin(a) * r;
        y = this.groundAt(world, x, z, c.y) + 0.4 + Math.random() * 2.2;
      }
      const v = i * 3;
      this.fireflyVel[v] += (Math.random() - 0.5) * dt * 1.2;
      this.fireflyVel[v + 1] += (Math.random() - 0.5) * dt * 0.8;
      this.fireflyVel[v + 2] += (Math.random() - 0.5) * dt * 1.2;
      for (let k = 0; k < 3; k++) this.fireflyVel[v + k] *= 0.985;
      pos.setXYZ(i, x + this.fireflyVel[v] * dt, y + this.fireflyVel[v + 1] * dt, z + this.fireflyVel[v + 2] * dt);
      // slow, unsynchronized blinking
      const blink = Math.max(0, Math.sin(this.time * 1.3 + this.fireflyPhase[i])) ** 2 * night;
      col.setXYZ(i, 1.0 * blink, 0.86 * blink, 0.42 * blink);
    }
    this.fireflies.userData.fresh = false;
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  private updateMotes(dt: number, c: THREE.Vector3, day: number): void {
    const mat = this.motes.material as THREE.PointsMaterial;
    mat.opacity = day * 0.45;
    this.motes.visible = day > 0.02;
    if (!this.motes.visible) {
      this.motes.userData.fresh = true;
      return;
    }
    const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const dx = x - c.x, dy = y - c.y, dz = z - c.z;
      if (this.motes.userData.fresh || dx * dx + dz * dz > 14 * 14 || dy < -2 || dy > 4) {
        x = c.x + (Math.random() - 0.5) * 26;
        y = c.y + Math.random() * 5 - 1;
        z = c.z + (Math.random() - 0.5) * 26;
      }
      const v = i * 3;
      this.moteVel[v] = Math.sin(this.time * 0.3 + i) * 0.25 + 0.15;
      this.moteVel[v + 1] = Math.sin(this.time * 0.5 + i * 1.7) * 0.12;
      this.moteVel[v + 2] = Math.cos(this.time * 0.27 + i * 0.6) * 0.25;
      pos.setXYZ(i, x + this.moteVel[v] * dt, y + this.moteVel[v + 1] * dt, z + this.moteVel[v + 2] * dt);
    }
    this.motes.userData.fresh = false;
    pos.needsUpdate = true;
  }
}

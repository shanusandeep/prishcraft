import * as THREE from 'three';

// Calm, warm, natural lighting: a gradient sky with a real sun and moon,
// soft sun shadows, and palettes that glide from night to golden hour to day.

type RGB = [number, number, number];

const hex = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

interface Palette {
  top: RGB;
  horizon: RGB;
  fog: RGB;
  light: RGB; // sun (or moon) color
  lightI: number;
  hemiSky: RGB;
  hemiGround: RGB;
  hemiI: number;
  cloud: RGB;
}

const P = (
  top: number, horizon: number, fog: number, light: number, lightI: number,
  hemiSky: number, hemiGround: number, hemiI: number, cloud: number,
): Palette => ({
  top: hex(top), horizon: hex(horizon), fog: hex(fog), light: hex(light), lightI,
  hemiSky: hex(hemiSky), hemiGround: hex(hemiGround), hemiI, cloud: hex(cloud),
});

// keyed by the sun's height: -1 midnight … 0 horizon … 1 noon
const KEYS: Array<[number, Palette]> = [
  [-1.0, P(0x0a1330, 0x1c2a52, 0x172140, 0xa9bdf0, 0.5, 0x4a5c90, 0x1c1c2a, 0.62, 0x2a3354)],
  [-0.22, P(0x101c40, 0x2a3866, 0x222c4e, 0xa9bdf0, 0.45, 0x52639a, 0x1e1e30, 0.62, 0x3a4468)],
  [-0.04, P(0x2e3c72, 0xe0957a, 0x8c707a, 0xff9a6a, 0.12, 0x8a7aa0, 0x2a2230, 0.5, 0xe8a890)],
  [0.1, P(0x5f8fcf, 0xffc286, 0xf0c49a, 0xffb478, 1.3, 0xffdcb8, 0x7a6448, 0.8, 0xffe0c4)],
  [0.35, P(0x78acdf, 0xf8dcbe, 0xefd9bf, 0xffe0b8, 1.5, 0xfdeedc, 0x857456, 0.9, 0xfff4e6)],
  [1.0, P(0x6fa6de, 0xf2e3cf, 0xebdfcc, 0xfff0d6, 1.6, 0xfdf2e4, 0x8a7a5c, 0.95, 0xfffaf2)],
];

// the shadow realm: an eerie violet dusk that never lifts
const SHADOW_REALM = P(0x120a24, 0x3a1f52, 0x261836, 0xb89ae0, 0.5, 0x4a3a6e, 0x100a18, 0.6, 0x3a2a50);

function paletteAt(s: number): Palette {
  if (s <= KEYS[0][0]) return KEYS[0][1];
  for (let i = 1; i < KEYS.length; i++) {
    const [s1, b] = KEYS[i];
    if (s <= s1) {
      const [s0, a] = KEYS[i - 1];
      const k = (s - s0) / (s1 - s0);
      return {
        top: mix(a.top, b.top, k), horizon: mix(a.horizon, b.horizon, k), fog: mix(a.fog, b.fog, k),
        light: mix(a.light, b.light, k), lightI: a.lightI + (b.lightI - a.lightI) * k,
        hemiSky: mix(a.hemiSky, b.hemiSky, k), hemiGround: mix(a.hemiGround, b.hemiGround, k),
        hemiI: a.hemiI + (b.hemiI - a.hemiI) * k, cloud: mix(a.cloud, b.cloud, k),
      };
    }
  }
  return KEYS[KEYS.length - 1][1];
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // pin to the far plane
}`;

// colors arrive as display-ready sRGB and leave untouched
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunVis;
uniform float uMoonVis;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55));
  col = mix(col, uHorizon * 0.92, clamp(-h * 3.0, 0.0, 1.0));
  float sd = max(dot(d, uSunDir), 0.0);
  // soft warm halo + a gentle disk
  col += uSunColor * (pow(sd, 6.0) * 0.18 + pow(sd, 48.0) * 0.35) * uSunVis;
  col = mix(col, vec3(1.0, 0.97, 0.88), smoothstep(0.9988, 0.9994, sd) * uSunVis);
  float md = max(dot(d, -uSunDir), 0.0);
  col += vec3(0.55, 0.62, 0.8) * pow(md, 90.0) * 0.25 * uMoonVis;
  col = mix(col, vec3(0.93, 0.95, 1.0), smoothstep(0.9993, 0.9996, md) * uMoonVis);
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private dome: THREE.Mesh;
  private stars: THREE.Points;
  private uniforms: Record<string, THREE.IUniform>;
  private shadowRadius: number;
  private sunDir = new THREE.Vector3(0.5, 0.8, 0.3).normalize();
  private lightDir = new THREE.Vector3().copy(this.sunDir);
  private lastQuantized = NaN;

  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer, private cloudMat: THREE.MeshLambertMaterial, lowPower: boolean) {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.uniforms = {
      uTop: { value: new THREE.Vector3() },
      uHorizon: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3() },
      uSunColor: { value: new THREE.Vector3(1, 0.85, 0.6) },
      uSunVis: { value: 1 },
      uMoonVis: { value: 0 },
    };
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
        side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
      }),
    );
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.dome.userData.noShadow = true;
    scene.add(this.dome);

    // a sprinkle of stars that fade in after dusk
    const starPos: number[] = [];
    for (let i = 0; i < 700; i++) {
      const u = Math.random() * Math.PI * 2;
      const y = 0.08 + Math.random() * 0.92;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.cos(u) * r * 280, y * 280, Math.sin(u) * r * 280);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0xfff6e8, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false,
    }));
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xfff0dc, 0x76654a, 1.0);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe6c2, 2.0);
    this.sun.castShadow = true;
    this.shadowRadius = lowPower ? 36 : 52;
    const size = lowPower ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    const cam = this.sun.shadow.camera;
    cam.left = -this.shadowRadius;
    cam.right = this.shadowRadius;
    cam.top = this.shadowRadius;
    cam.bottom = -this.shadowRadius;
    cam.near = 1;
    cam.far = 220;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 3;
    scene.add(this.sun);
    scene.add(this.sun.target);

    scene.fog = new THREE.Fog(0xefd9bf, 50, 118);
  }

  /**
   * Move the sun and recolor the world for this time of day.
   * t: 0..1 around the clock (0.25 noon, 0.75 midnight).
   */
  update(t: number, realm: string): void {
    const theta = t * Math.PI * 2;
    // quantize the sun's march so shadows step gently instead of shimmering
    const q = Math.round(theta / 0.004) * 0.004;
    const s = Math.sin(theta);
    if (q !== this.lastQuantized) {
      this.lastQuantized = q;
      this.sunDir.set(Math.cos(q), Math.sin(q) * 0.92, 0.38).normalize();
    }

    const pal = realm === 'shadow' ? SHADOW_REALM : paletteAt(s);
    const isMoon = s < 0 || realm === 'shadow';
    // the light comes from the sun by day, the moon by night; never from below a low angle
    this.lightDir.copy(this.sunDir);
    if (isMoon) this.lightDir.negate();
    if (this.lightDir.y < 0.32) {
      this.lightDir.y = 0.32;
      this.lightDir.normalize();
    }

    (this.uniforms.uTop.value as THREE.Vector3).set(...pal.top);
    (this.uniforms.uHorizon.value as THREE.Vector3).set(...pal.horizon);
    (this.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    (this.uniforms.uSunColor.value as THREE.Vector3).set(...pal.light);
    this.uniforms.uSunVis.value = realm === 'shadow' ? 0 : THREE.MathUtils.smoothstep(s, -0.08, 0.05);
    this.uniforms.uMoonVis.value = THREE.MathUtils.smoothstep(-s, -0.02, 0.15);
    (this.stars.material as THREE.PointsMaterial).opacity =
      realm === 'shadow' ? 0.7 : THREE.MathUtils.smoothstep(-s, 0.02, 0.3) * 0.9;

    // near the horizon the light fades out so the sun/moon handoff is invisible
    const handoff = realm === 'shadow' ? 1 : THREE.MathUtils.smoothstep(Math.abs(s), 0.0, 0.12);
    this.sun.color.setRGB(...pal.light, THREE.SRGBColorSpace);
    this.sun.intensity = pal.lightI * handoff;
    this.hemi.color.setRGB(...pal.hemiSky, THREE.SRGBColorSpace);
    this.hemi.groundColor.setRGB(...pal.hemiGround, THREE.SRGBColorSpace);
    this.hemi.intensity = pal.hemiI;
    (this.scene.fog as THREE.Fog).color.setRGB(...pal.fog, THREE.SRGBColorSpace);
    this.cloudMat.color.setRGB(...pal.cloud, THREE.SRGBColorSpace);
    this.cloudMat.opacity = realm === 'shadow' ? 0.35 : 0.55 + 0.3 * THREE.MathUtils.smoothstep(s, -0.1, 0.3);
  }

  /** Keep the sky around the camera and the shadow box around the player. */
  follow(camPos: THREE.Vector3, focus: THREE.Vector3): void {
    this.dome.position.copy(camPos);
    this.stars.position.copy(camPos);

    // snap the shadow camera to whole shadow texels (in light space) so
    // shadow edges don't crawl as you walk
    const d = this.lightDir;
    const right = new THREE.Vector3(0, 1, 0).cross(d);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(d, right);
    const texel = (this.shadowRadius * 2) / this.sun.shadow.mapSize.x;
    const tx = Math.round(focus.dot(right) / texel) * texel;
    const ty = Math.round(focus.dot(up) / texel) * texel;
    const tz = focus.dot(d);
    const target = right.multiplyScalar(tx).addScaledVector(up, ty).addScaledVector(d, tz);
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(d, 110);
    this.sun.target.updateMatrixWorld();
  }
}

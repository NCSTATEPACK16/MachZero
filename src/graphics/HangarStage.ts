/**
 * Hangar staging (IMPLEMENTATION §G decision 15): the set the garage ship stands in. Garage only, owned by
 * ShipPreview, all procedural (public/game does not grow).
 *
 * - The floor replaces today's disc: a larger, glossy `MeshStandardMaterial` that picks the scene's environment up
 *   as its reflection (no mirror pass, a sixth of its strength) and keeps the key light's shadow. Same program as the disc.
 * - The plinth ring stays and breathes: opacity 0.55–0.9 at 0.5 Hz (steady at 0.8 under reduced motion).
 * - `extras` holds what is new: the curved back wall of strip lights (one merged mesh, unlit, vertex colours) and
 *   the spotlight cone (one open cone, unlit, vertex-colour alpha fading downward, additive, no depth write; no real
 *   SpotLight, which would cost every lit material). +2 meshes, +2 draw calls, +2 programs.
 *
 * Nothing here allocates per frame.
 */
import * as THREE from 'three';

export const FLOOR_Y = -0.56;
const RING_Y = -0.55;
const RING_HZ = 0.5;
const RING_MIN = 0.55;
const RING_MAX = 0.9;
/** Today's ring opacity: the steady value under reduced motion. */
export const RING_STEADY = 0.8;

/**
 * The back wall: an arc of radius WALL_R behind the ship (the camera sits at +z), spanning ±WALL_SPAN. The camera looks
 * down at the ship, so only the wall's lower 2 m are in frame: the strips sit there.
 */
const WALL_R = 8;
const WALL_SPAN = 1.25; // rad either side of −z
const WALL_SEGS = 40;
const BANDS: readonly { y: number; h: number; color: number; k: number }[] = [
  { y: FLOOR_Y + 0.02, h: 0.05, color: 0x2bd9ff, k: 0.9 }, // the floor line
  { y: 0.35, h: 0.06, color: 0x2bd9ff, k: 0.6 },
  { y: 1.05, h: 0.04, color: 0xff4fd8, k: 0.5 },
  { y: 1.8, h: 0.08, color: 0x2bd9ff, k: 0.45 },
];
const RIBS = 9;
const RIB_W = 0.05;
const RIB_TOP = 3;

/** The cone: from a lamp above the ship down to the floor. */
const CONE_TOP_Y = 6.2;
const CONE_TOP_R = 0.35;
const CONE_BOTTOM_R = 3.1;
const CONE_ALPHA_TOP = 0.07;
const CONE_ALPHA_BOTTOM = 0;

function wallGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const at = (a: number, y: number) => [Math.sin(a) * WALL_R, y, -Math.cos(a) * WALL_R];
  const quad = (p0: number[], p1: number[], p2: number[], p3: number[], color: number, k: number) => {
    c.set(color).multiplyScalar(k);
    for (const p of [p0, p1, p2, p0, p2, p3]) {
      pos.push(p[0], p[1], p[2]);
      col.push(c.r, c.g, c.b);
    }
  };
  // Horizontal bands along the arc.
  for (const b of BANDS)
    for (let i = 0; i < WALL_SEGS; i++) {
      const a0 = -WALL_SPAN + (2 * WALL_SPAN * i) / WALL_SEGS;
      const a1 = -WALL_SPAN + (2 * WALL_SPAN * (i + 1)) / WALL_SEGS;
      quad(at(a0, b.y), at(a1, b.y), at(a1, b.y + b.h), at(a0, b.y + b.h), b.color, b.k);
    }
  // Vertical ribs, dimmer, from the floor up.
  for (let i = 0; i < RIBS; i++) {
    const a = -WALL_SPAN + (2 * WALL_SPAN * (i + 0.5)) / RIBS;
    const d = RIB_W / WALL_R / 2;
    quad(at(a - d, FLOOR_Y), at(a + d, FLOOR_Y), at(a + d, RIB_TOP), at(a - d, RIB_TOP), 0x5a6cff, 0.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function coneGeometry(): THREE.BufferGeometry {
  const h = CONE_TOP_Y - FLOOR_Y;
  const g = new THREE.CylinderGeometry(CONE_TOP_R, CONE_BOTTOM_R, h, 40, 1, true);
  g.translate(0, FLOOR_Y + h / 2, 0);
  // RGBA vertex colours: a cool white whose alpha fades from the lamp down to the floor.
  const p = g.getAttribute('position');
  const rgba = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const u = (p.getY(i) - FLOOR_Y) / h; // 0 at the floor, 1 at the lamp
    rgba[i * 4] = 0.55;
    rgba[i * 4 + 1] = 0.85;
    rgba[i * 4 + 2] = 1;
    rgba[i * 4 + 3] = CONE_ALPHA_BOTTOM + (CONE_ALPHA_TOP - CONE_ALPHA_BOTTOM) * u * u;
  }
  g.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  return g;
}

export class HangarStage {
  readonly group = new THREE.Group();
  /** What staging adds over G1's set (the wall and the cone); the debug hook hides it to measure the cost. */
  readonly extras = new THREE.Group();
  readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  readonly floor: THREE.Mesh;
  private readonly owned: { dispose(): void }[] = [];

  constructor() {
    const ringGeo = new THREE.RingGeometry(2.7, 2.9, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x2bd9ff, toneMapped: false, transparent: true, opacity: RING_STEADY, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(ringGeo, ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = RING_Y;

    const floorGeo = new THREE.CircleGeometry(WALL_R, 64); // it ends at the wall's floor line
    // The environment is a magenta-and-cyan sky: at full strength a glossy floor turns it into a magenta sea, so the
    // floor takes a third of it (still a reflection, still the disc's program).
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0a0e24, metalness: 0.6, roughness: 0.18, envMapIntensity: 0.15 });
    this.floor = new THREE.Mesh(floorGeo, floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = FLOOR_Y;
    this.floor.receiveShadow = true;

    const wallGeo = wallGeometry();
    const wallMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.name = 'hangar-wall';

    const coneGeo = coneGeometry();
    const coneMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    coneMat.forceSinglePass = true; // one draw call for both sides
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.name = 'hangar-cone';
    cone.renderOrder = 1;

    this.extras.add(wall, cone);
    this.group.add(this.floor, this.ring, this.extras);
    this.owned.push(ringGeo, ringMat, floorGeo, floorMat, wallGeo, wallMat, coneGeo, coneMat);
  }

  /** One frame: the ring breathes (steady under reduced motion). */
  update(timeSec: number, reduced: boolean): void {
    this.ring.material.opacity = reduced
      ? RING_STEADY
      : RING_MIN + (RING_MAX - RING_MIN) * (0.5 + 0.5 * Math.sin(timeSec * RING_HZ * Math.PI * 2));
  }

  dispose(): void {
    for (const d of this.owned) d.dispose();
  }
}

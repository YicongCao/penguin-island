import * as THREE from 'three';
import type { LandingEvent } from '../game/contracts';
import { FERRY_POSES } from './boardData';
import {
  StageResources,
  addBall,
  addBox,
  addCyl,
  addFlatCircle,
  addGroup,
  addMesh,
  addStroke,
  bakeStaticGroup,
  createSeededRng,
} from './geometry';

export interface PenguinRig {
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  readonly leftWing: THREE.Mesh;
  readonly rightWing: THREE.Mesh;
  readonly scarfTail: THREE.Group;
}

export interface FerryRig {
  readonly root: THREE.Group;
  readonly hullGroup: THREE.Group;
  readonly deckAnchor: THREE.Object3D;
  readonly smokePuffs: readonly {
    mesh: THREE.Mesh;
    basePos: THREE.Vector3;
    baseScale: THREE.Vector3;
    phase: number;
  }[];
  readonly wakeGroup: THREE.Group;
}

export interface CargoPlaneRig {
  readonly root: THREE.Group;
  readonly airframe: THREE.Group;
  readonly seatAnchor: THREE.Object3D;
  readonly parkedPosition: THREE.Vector3;
  readonly parkedQuaternion: THREE.Quaternion;
  readonly parkedScale: number;
  readonly runwayForward: THREE.Vector3;
}

export interface DieRig {
  readonly root: THREE.Group;
  readonly pivot: THREE.Group;
  readonly cube: THREE.Group;
  readonly flourishes: THREE.Group;
}

export interface EventPropsRig {
  readonly root: THREE.Group;
  readonly stage: THREE.Group;
  readonly props: Readonly<Record<LandingEvent['art'], THREE.Group>>;
  readonly ring: THREE.Mesh;
  readonly sparkles: THREE.Group;
}

export function buildPenguin(res: StageResources): PenguinRig {
  const root = new THREE.Group();
  root.name = 'PenguinPawn';

  const body = addGroup(root);

  // Orange feet
  for (const side of [-1, 1] as const) {
    addBall(res, body, '#ffae54', [side * 0.24, 0.105, 0.18], [0.24, 0.12, 0.32]);
  }
  // Navy body & cream belly
  addBall(res, body, '#243648', [0, 0.55, 0], [0.52, 0.56, 0.43]);
  addBall(res, body, '#fff5da', [0, 0.46, 0.247], [0.383, 0.401, 0.236]);

  // Flippers (pivoted cleanly for hop animation)
  const leftWing = addBall(res, body, '#2b4358', [-0.49, 0.57, 0.02], [0.16, 0.36, 0.133]);
  leftWing.rotation.z = -0.44;
  const rightWing = addBall(res, body, '#2b4358', [0.49, 0.57, 0.02], [0.16, 0.36, 0.133]);
  rightWing.rotation.z = 0.44;

  // Head, expressive face patches, eyes, blush, beak
  addBall(res, body, '#253649', [0, 1.0, 0.012], [0.462, 0.42, 0.391]);
  for (const side of [-1, 1] as const) {
    addBall(res, body, '#fff6d9', [side * 0.156, 1.045, 0.29], [0.22, 0.241, 0.143]);
    addBall(res, body, '#182b40', [side * 0.158, 1.105, 0.405], [0.059, 0.084, 0.033]);
    addBall(res, body, '#fff9e3', [side * 0.158 - 0.013, 1.133, 0.43], [0.02, 0.024, 0.014], false);
    addBall(res, body, '#edaa84', [side * 0.242, 0.986, 0.392], [0.05, 0.025, 0.014], false);
  }
  const beak = addBall(res, body, '#ffab4c', [0, 1.007, 0.436], [0.139, 0.073, 0.139]);
  beak.rotation.x = -0.12;

  // Signature red scarf + fluttering tail
  const scarf = addMesh(
    res,
    new THREE.TorusGeometry(0.365, 0.088, 12, 36),
    '#e84a47',
    body,
    [0, 0.763, 0.004],
  );
  scarf.rotation.x = Math.PI / 2;
  scarf.scale.y = 0.95;

  const knot = addBall(res, body, '#ec544a', [0.202, 0.727, 0.359], [0.123, 0.121, 0.106]);
  knot.rotation.z = 0.21;

  const scarfTail = addGroup(body, 0.202, 0.727, 0.359);
  const tail = addBox(res, scarfTail, '#e9554a', [0.098, -0.157, 0.046], [0.17, 0.38, 0.096], 0.053);
  tail.rotation.z = 0.29;
  const trim = addBox(res, scarfTail, '#fff0bf', [0.144, -0.279, 0.098], [0.15, 0.038, 0.022], 0.014);
  trim.rotation.z = 0.29;

  return { root, body, leftWing, rightWing, scarfTail };
}

export function buildFerry(res: StageResources): FerryRig {
  const root = new THREE.Group();
  root.name = 'NavyFerry';
  root.position.set(FERRY_POSES.docked.x, FERRY_POSES.docked.y, FERRY_POSES.docked.z);
  root.rotation.y = FERRY_POSES.docked.angle;
  root.scale.setScalar(1.26);

  const hullGroup = addGroup(root);
  const hullScratch = new THREE.Group();

  addBall(res, hullScratch, '#bf4240', [0, 0.19, 0], [0.37, 0.23, 0.91]);
  addBox(res, hullScratch, '#f1d7ae', [0, 0.31, 0], [0.65, 0.105, 1.48], 0.1);
  addBox(res, hullScratch, '#ffe4b8', [0, 0.46, 0.06], [0.51, 0.25, 0.73], 0.08);
  for (const side of [-1, 1] as const) {
    for (let i = -1; i <= 1; i++) {
      addBox(res, hullScratch, '#42647e', [side * 0.262, 0.48, i * 0.17 + 0.09], [0.029, 0.092, 0.1], 0.01, false);
    }
  }
  addBox(res, hullScratch, '#fc7850', [0, 0.62, 0.01], [0.59, 0.11, 0.75], 0.045);
  addBox(res, hullScratch, '#fff0cc', [0, 0.72, 0.12], [0.36, 0.12, 0.36], 0.045);
  addCyl(res, hullScratch, '#e46e42', [0, 0.87, -0.16], 0.103, 0.35, 0.12, 14);
  addCyl(res, hullScratch, '#71434f', [0, 1.055, -0.16], 0.11, 0.08, 0.12, 14);
  bakeStaticGroup(res, hullScratch, hullGroup);

  const smokePuffs: {
    mesh: THREE.Mesh;
    basePos: THREE.Vector3;
    baseScale: THREE.Vector3;
    phase: number;
  }[] = [];
  for (let i = 0; i < 3; i++) {
    const bp = new THREE.Vector3(0.025 + i * 0.096, 1.16 + i * 0.1, -0.22 - i * 0.1);
    const bs = new THREE.Vector3(0.08 + i * 0.021, 0.065 + i * 0.015, 0.078 + i * 0.018);
    const mesh = addBall(res, hullGroup, '#dce9dc', [bp.x, bp.y, bp.z], [bs.x, bs.y, bs.z], false);
    smokePuffs.push({ mesh, basePos: bp, baseScale: bs, phase: i / 3 });
  }

  const wakeGroup = addGroup(root);
  const wakeMat = res.clearMat('#d8f5dd', 0.66);
  for (const side of [-1, 1] as const) {
    addStroke(
      res,
      wakeGroup,
      [
        [side * 0.22, 0.04, -0.67],
        [side * 0.46, 0.04, -1.08],
        [side * 0.49, 0.04, -1.27],
      ],
      wakeMat,
      0.029,
    );
  }

  // Foredeck spot where the single penguin rides across the strait
  const deckAnchor = new THREE.Object3D();
  deckAnchor.position.set(0, 0.365, 0.56);
  hullGroup.add(deckAnchor);

  return { root, hullGroup, deckAnchor, smokePuffs, wakeGroup };
}

export function buildCargoPlane(
  res: StageResources,
  runwayTransform: { readonly position: THREE.Vector3; readonly quaternion: THREE.Quaternion },
): CargoPlaneRig {
  const root = new THREE.Group();
  root.name = 'AirfieldCargoPlane';

  const airframe = addGroup(root);
  const planeScratch = new THREE.Group();

  // Landing gear wheels
  for (const z of [-0.2, 0.2] as const) {
    addBall(res, planeScratch, '#323e52', [-0.105, 0.078, z], [0.1, 0.092, 0.055]);
  }
  addBall(res, planeScratch, '#393e56', [0.53, 0.069, 0], [0.073, 0.075, 0.056]);

  // Fuselage, cockpit glass, stripes
  addBall(res, planeScratch, '#eee7cd', [0, 0.251, 0], [0.802, 0.166, 0.154]);
  addBall(res, planeScratch, '#5285ad', [0.403, 0.367, 0], [0.232, 0.074, 0.126]);
  for (const z of [-0.123, 0.123] as const) {
    addBox(res, planeScratch, '#629baf', [-0.18, 0.254, z], [0.55, 0.058, 0.016], 0.007, false);
  }

  // Swept wings, orange wingtips, tail stabilizers, orange tail fin, nose cone
  for (const side of [-1, 1] as const) {
    const wing = addBox(res, planeScratch, '#90c8d1', [-0.08, 0.238, side * 0.34], [0.36, 0.06, 0.683], 0.054);
    wing.rotation.y = -side * 0.344;
    const tip = addBox(res, planeScratch, '#e07b4c', [-0.184, 0.239, side * 0.622], [0.3, 0.061, 0.12], 0.038);
    tip.rotation.y = -side * 0.344;
    const tailwing = addBox(res, planeScratch, '#8ac1c9', [-0.553, 0.296, side * 0.165], [0.236, 0.043, 0.31], 0.041);
    tailwing.rotation.y = -side * 0.38;
  }
  const fin = addBox(res, planeScratch, '#e7784a', [-0.584, 0.439, 0], [0.26, 0.235, 0.061], 0.035);
  fin.rotation.z = -0.34;
  addBall(res, planeScratch, '#d4824f', [0.768, 0.233, 0], [0.07, 0.063, 0.064]);
  bakeStaticGroup(res, planeScratch, airframe);

  // Passenger mount right behind cockpit so the single penguin is clearly visible during takeoff
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(-0.08, 0.35, 0);
  airframe.add(seatAnchor);

  // Compute exact world parked pose matching still.mjs runway child (0.54, 0.159, -0.03), rotY = -0.03
  const localOffset = new THREE.Vector3(0.54, 0.159, -0.03);
  const parkedPosition = localOffset
    .clone()
    .applyQuaternion(runwayTransform.quaternion)
    .add(runwayTransform.position);

  const localRot = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.03, 0));
  const parkedQuaternion = runwayTransform.quaternion.clone().multiply(localRot);
  const parkedScale = 1.09;

  // Forward heading (+X in plane local space) in world space
  const runwayForward = new THREE.Vector3(1, 0, 0).applyQuaternion(parkedQuaternion).normalize();

  root.position.copy(parkedPosition);
  root.quaternion.copy(parkedQuaternion);
  root.scale.setScalar(parkedScale);

  return {
    root,
    airframe,
    seatAnchor,
    parkedPosition,
    parkedQuaternion,
    parkedScale,
    runwayForward,
  };
}

/**
 * Exact local Euler rotations for `die.cube` so the specified face (1..6) points along +Z
 * (directly facing the camera-aligned die pivot).
 *
 * Face placement on die cube (matching still.mjs):
 *   1 -> +Y, 2 -> +Z, 3 -> -X, 4 -> +X, 5 -> -Z, 6 -> -Y
 */
export const DIE_FACE_ROTATIONS: Readonly<Record<number, readonly [number, number, number]>> = {
  1: [Math.PI / 2, 0, 0],
  2: [0, 0, 0],
  3: [0, Math.PI / 2, 0],
  4: [0, -Math.PI / 2, 0],
  5: [0, Math.PI, 0],
  6: [-Math.PI / 2, 0, 0],
};

export function buildDie(res: StageResources): DieRig {
  const root = new THREE.Group();
  root.name = 'VoyageDie';
  root.visible = false;

  const pivot = addGroup(root);
  const cube = addGroup(pivot);
  const cubeScratch = new THREE.Group();

  const bodyMat = res.material('#ffedac', 0.28);
  const rimMat = res.material('#f5c976', 0.46);
  const insetMat = res.material('#fff0c6', 0.55);
  const pipMat = res.material('#254154', 0.45);

  addBox(res, cubeScratch, bodyMat, [0, 0, 0], [1.8, 1.8, 1.8], 0.24);

  const dots: Record<number, readonly (readonly [number, number])[]> = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    5: [[-1, -1], [-1, 1], [0, 0], [1, -1], [1, 1]],
    6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
  };

  const faces: readonly [number, number, number, number][] = [
    [0, 0, 0, 2],
    [0, Math.PI, 0, 5],
    [0, Math.PI / 2, 0, 4],
    [0, -Math.PI / 2, 0, 3],
    [-Math.PI / 2, 0, 0, 1],
    [Math.PI / 2, 0, 0, 6],
  ];

  for (const [xr, yr, zr, n] of faces) {
    const faceGroup = addGroup(cubeScratch);
    faceGroup.rotation.set(xr, yr, zr);
    addBox(res, faceGroup, rimMat, [0, 0, 0.895], [1.39, 1.39, 0.06], 0.029, false);
    addBox(res, faceGroup, insetMat, [0, 0, 0.93], [1.3, 1.3, 0.045], 0.019, false);
    for (const [dx, dy] of dots[n]) {
      addBall(res, faceGroup, pipMat, [dx * 0.34, dy * 0.34, 0.959], [0.115, 0.115, 0.024], false);
    }
  }
  bakeStaticGroup(res, cubeScratch, cube);

  const flourishes = addGroup(root, 0, -0.45, 0);
  const rng = createSeededRng(20261209);
  addStroke(
    res,
    flourishes,
    [
      [-0.76, 0.62, -0.66],
      [-1.01, 0.25, -0.43],
      [-1.25, 0.09, 0.19],
    ],
    res.clearMat('#fff4bb', 0.76),
    0.045,
  );
  addStroke(
    res,
    flourishes,
    [
      [0.74, -0.43, 0.4],
      [0.99, -0.31, 0.25],
      [1.25, -0.18, -0.16],
    ],
    res.clearMat('#ffe68e', 0.72),
    0.035,
  );
  for (let i = 0; i < 6; i++) {
    const a = i * 1.2;
    addBall(
      res,
      flourishes,
      i % 2 ? '#fff1c0' : '#ffca68',
      [Math.sin(a) * rng.range(1.03, 1.42), rng.range(-0.45, 1.12), Math.cos(a) * rng.range(0.4, 0.77)],
      [0.045, 0.045, 0.045],
      false,
    );
  }

  return { root, pivot, cube, flourishes };
}

function addCrateProp(
  res: StageResources,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  scale = 0.45,
  color = '#c6894e',
): THREE.Group {
  const p = addGroup(parent, x, y, z, 0.13);
  p.scale.setScalar(scale);
  addBox(res, p, color, [0, 0.5, 0], [1, 1, 1], 0.08);
  // Front & side wooden slats for clean 3D look from any angle
  for (const sign of [-1, 1] as const) {
    addBox(res, p, '#efc476', [sign * 0.38, 0.52, 0.512], [0.11, 0.88, 0.065], 0.018);
    addBox(res, p, '#efc476', [0, 0.52 + sign * 0.36, 0.512], [0.86, 0.11, 0.065], 0.018);
    addBox(res, p, '#efc476', [0.512, 0.52, sign * 0.38], [0.065, 0.88, 0.11], 0.018);
    addBox(res, p, '#efc476', [0.512, 0.52 + sign * 0.36, 0], [0.065, 0.11, 0.86], 0.018);
  }
  const braceF = addBox(res, p, '#efc476', [0, 0.51, 0.519], [0.12, 0.91, 0.065], 0.018);
  braceF.rotation.z = 0.72;
  const braceS = addBox(res, p, '#efc476', [0.519, 0.51, 0], [0.065, 0.91, 0.12], 0.018);
  braceS.rotation.x = 0.72;
  return p;
}

export function buildEventProps(res: StageResources): EventPropsRig {
  const root = new THREE.Group();
  root.name = 'LandingEventProps';
  root.visible = false;

  const stage = addGroup(root);

  // Pedestal ring & sparkles shared across event props
  const ring = addMesh(
    res,
    new THREE.TorusGeometry(0.82, 0.044, 9, 36),
    res.emissiveMat('#ffcf6d', '#ffb830', 0.25, 0.45),
    stage,
    [0, -0.13, 0],
    false,
    false,
  );
  ring.rotation.x = -Math.PI / 2;

  const sparkles = addGroup(stage);
  const rng = createSeededRng(20261211);
  for (let i = 0; i < 10; i++) {
    const a = (i * 2 * Math.PI) / 10;
    addBall(
      res,
      sparkles,
      i % 2 ? '#ffd78a' : '#ffebae',
      [Math.sin(a) * rng.range(0.62, 1.05), rng.range(0.55, 1.32), Math.cos(a) * rng.range(0.55, 0.95)],
      [0.05, 0.05, 0.05],
      false,
    );
  }

  // 1. 'crate' (Supply crate pair — matching event.png)
  const crateGroup = addGroup(stage);
  addCrateProp(res, crateGroup, 0, 0, 0, 1.04, '#d38f52');
  addCrateProp(res, crateGroup, 0.46, -0.25, 0.46, 0.58, '#cf7b4b');

  // 2. 'marsh' (Swamp mud puddle + tilted warning plank + reeds + bubbles)
  const marshGroup = addGroup(stage);
  addCyl(res, marshGroup, '#6f8463', [0, -0.03, 0], 0.72, 0.1, 0.78, 24);
  addCyl(res, marshGroup, '#516b52', [0.04, 0.03, -0.02], 0.56, 0.06, 0.6, 22);
  // Tilted timber plank & warning sign sticking out of bog
  const plank = addBox(res, marshGroup, '#8b5d42', [-0.14, 0.26, 0.06], [0.34, 0.07, 0.84], 0.02);
  plank.rotation.set(0.32, 0.35, -0.28);
  const post = addCyl(res, marshGroup, '#744c36', [0.22, 0.44, -0.14], 0.045, 0.92, 0.055, 10);
  post.rotation.z = -0.14;
  const warnSign = addBox(res, marshGroup, '#f2b84b', [0.27, 0.82, -0.14], [0.46, 0.34, 0.07], 0.035);
  warnSign.rotation.set(0, -0.25, -0.14);
  addBox(res, marshGroup, '#e84f46', [0.27, 0.85, -0.1], [0.08, 0.16, 0.02], 0.01);
  addBall(res, marshGroup, '#e84f46', [0.27, 0.71, -0.1], [0.045, 0.045, 0.02]);
  // Cattail reeds
  for (const [rx, rz, h] of [
    [-0.44, -0.18, 0.68],
    [-0.36, -0.32, 0.58],
    [0.42, 0.24, 0.54],
  ] as const) {
    addStroke(res, marshGroup, [[rx, 0.02, rz], [rx * 1.06, h * 0.6, rz], [rx * 1.12, h, rz]], '#6b814d', 0.028);
    addBall(res, marshGroup, '#8e673c', [rx * 1.12, h, rz], [0.065, 0.125, 0.06]);
  }
  // Marsh bubbles
  addBall(res, marshGroup, '#a7d188', [-0.06, 0.14, 0.36], [0.13, 0.1, 0.13]);
  addBall(res, marshGroup, '#c8e6a0', [0.16, 0.18, 0.26], [0.09, 0.09, 0.09]);
  addBall(res, marshGroup, '#b8dd94', [0.05, 0.38, 0.28], [0.065, 0.065, 0.065]);

  // 3. 'wave' (Sculpted curling ocean wave + red/cream harbor lifebuoy)
  const waveGroup = addGroup(stage);
  addFlatCircle(res, waveGroup, '#58c9cb', [0, -0.06, 0], 0.74, 0.68);
  // Layered sculpted wave crest
  const crest1 = addMesh(
    res,
    new THREE.TorusGeometry(0.46, 0.16, 12, 24, Math.PI * 1.15),
    '#2c9eb9',
    waveGroup,
    [-0.08, 0.36, -0.08],
  );
  crest1.rotation.set(0.18, 0.28, 0.15);
  const crest2 = addMesh(
    res,
    new THREE.TorusGeometry(0.36, 0.12, 10, 20, Math.PI * 1.05),
    '#58c9cb',
    waveGroup,
    [0.08, 0.3, 0.08],
  );
  crest2.rotation.set(0.12, 0.28, 0.25);
  // White foam pearls along crest
  for (let i = 0; i < 6; i++) {
    const a = 0.4 + i * 0.42;
    addBall(
      res,
      waveGroup,
      '#eef8f6',
      [-0.08 + Math.cos(a) * 0.48, 0.38 + Math.sin(a) * 0.48, -0.02 + (i % 2) * 0.08],
      [0.11, 0.095, 0.11],
      false,
    );
  }
  // Bobbing lifebuoy
  const buoy = addGroup(waveGroup, 0.28, 0.16, 0.34, 0.4);
  buoy.rotation.x = 0.45;
  addMesh(res, new THREE.TorusGeometry(0.24, 0.082, 10, 24), '#fff0c7', buoy, [0, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const band = addBox(res, buoy, '#e84f46', [Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0], [0.1, 0.14, 0.175], 0.02);
    band.rotation.z = a;
  }

  // 4. 'ticket' (Oversized collectible ferry/dispatch boarding pass trophy)
  const ticketGroup = addGroup(stage);
  const card = addGroup(ticketGroup, 0, 0.56, 0, -0.22);
  card.rotation.x = -0.14;
  card.rotation.z = 0.09;
  // Cream ticket body
  addBox(res, card, '#fff0c7', [0, 0, 0], [1.18, 0.72, 0.11], 0.045);
  // Vermilion top header stripe
  addBox(res, card, '#e84f46', [0, 0.22, 0.025], [1.14, 0.21, 0.095], 0.03);
  // Perforated stub divider & gold seal
  addBox(res, card, '#d59869', [0.26, -0.09, 0.056], [0.035, 0.42, 0.02], 0.008);
  addCyl(res, card, '#ffc95c', [-0.26, -0.08, 0.06], 0.16, 0.04, 0.16, 18).rotation.x = Math.PI / 2;
  // Printed emblem lines
  addBox(res, card, '#347674', [0.02, -0.02, 0.062], [0.34, 0.065, 0.02], 0.01);
  addBox(res, card, '#875743', [0.0, -0.14, 0.062], [0.3, 0.05, 0.02], 0.01);
  addBox(res, card, '#4167a1', [0.43, -0.08, 0.062], [0.16, 0.24, 0.02], 0.015);
  // Side ticket punch notches
  for (const side of [-1, 1] as const) {
    addCyl(res, card, '#d59869', [side * 0.59, -0.02, 0], 0.085, 0.125, 0.085, 12).rotation.x = Math.PI / 2;
  }

  const props: Record<LandingEvent['art'], THREE.Group> = {
    crate: crateGroup,
    marsh: marshGroup,
    wave: waveGroup,
    ticket: ticketGroup,
  };

  for (const key of Object.keys(props) as LandingEvent['art'][]) {
    props[key].visible = false;
  }

  return { root, stage, props, ring, sparkles };
}

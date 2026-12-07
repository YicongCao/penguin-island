import * as THREE from 'three';
import type { NodeId } from '../game/contracts';
import type { Frame, Shot, Stage } from './contracts';
import {
  FERRY_POSES,
  NODES,
  PALETTE,
  TILE_TOP_Y,
} from './boardData';
import { StageResources } from './geometry';
import { buildWorld } from './worldBuilder';
import {
  DIE_FACE_ROTATIONS,
  buildCargoPlane,
  buildDie,
  buildEventProps,
  buildFerry,
  buildPenguin,
} from './actors';

export type { Frame, Shot, Stage } from './contracts';

const OVERVIEW_LOOK = new THREE.Vector3(0.0, 0.28, 0.18);
const OVERVIEW_OFFSET = new THREE.Vector3(6.4, 17.72, 24.82);
const FOLLOW_OFFSET = new THREE.Vector3(8.0, 17.2, 18.2);
const OVERVIEW_MIN_HALF_W = 14.55;
const OVERVIEW_MIN_HALF_H = 8.2;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function createStage(): Stage {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.17;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = new THREE.FogExp2(PALETTE.fog, 0.015);

  // Studio-warm diorama lighting matching approved concept renders
  const hemi = new THREE.HemisphereLight('#fff0cb', '#3e7189', 2.4);
  const sun = new THREE.DirectionalLight('#fff3d5', 3.1);
  sun.position.set(-8, 17, 9);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -17;
  sun.shadow.camera.right = 17;
  sun.shadow.camera.top = 15;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 50;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.027;

  const fill = new THREE.DirectionalLight('#bce9ff', 0.85);
  fill.position.set(9, 8, -12);
  scene.add(hemi, sun, sun.target, fill);

  const res = new StageResources();
  const world = buildWorld(res);
  scene.add(world.root);

  // Single penguin pawn + vehicles + die + landing event props
  const penguin = buildPenguin(res);
  const ferry = buildFerry(res);
  const plane = buildCargoPlane(res, world.runwayTransform);
  const die = buildDie(res);
  const eventProps = buildEventProps(res);
  scene.add(penguin.root, ferry.root, plane.root, die.root, eventProps.root);

  // Match both endpoint tangents to the saved poses, so boarding and unloading do not jump.
  const { moored, docked } = FERRY_POSES;
  const ferryStart = new THREE.Vector3(moored.x, moored.y, moored.z);
  const ferryEnd = new THREE.Vector3(docked.x, docked.y, docked.z);
  const ferryCurve = new THREE.CubicBezierCurve3(
    ferryStart,
    ferryStart.clone().addScaledVector(new THREE.Vector3(Math.sin(moored.angle), 0, Math.cos(moored.angle)), 1.05),
    ferryEnd.clone().addScaledVector(new THREE.Vector3(Math.sin(docked.angle), 0, Math.cos(docked.angle)), -0.65),
    ferryEnd,
  );

  const runwayLiftoff = plane.parkedPosition
    .clone()
    .addScaledVector(plane.runwayForward, 1.35)
    .add(new THREE.Vector3(0, 0.35, 0));
  const airDropHover = new THREE.Vector3(NODES.Z[0] + 0.12, TILE_TOP_Y + 0.65, NODES.Z[1] + 0.1);
  const airCurve = new THREE.CatmullRomCurve3([
    plane.parkedPosition.clone(),
    runwayLiftoff,
    new THREE.Vector3(6.45, 2.55, 1.45),
    new THREE.Vector3(6.55, 3.25, -0.75),
    airDropHover,
  ]);
  const airFlyAwayEnd = new THREE.Vector3(3.6, 5.2, -5.6);

  // Orthographic camera with dynamic viewport/shot framing (negative near prevents ocean near-clip on tall portrait)
  let cssWidth = 1280;
  let cssHeight = 720;
  const camera = new THREE.OrthographicCamera(-14.5, 14.5, 8.2, -8.2, -60, 160);

  const camLook = OVERVIEW_LOOK.clone();
  const camOffset = OVERVIEW_OFFSET.clone();
  let camHalfH = OVERVIEW_MIN_HALF_H;
  let initialized = false;
  let lastNow = 0;

  // Live ferry smoothing state (snaps on first frame / reduced motion)
  const ferryPos = new THREE.Vector3(FERRY_POSES.docked.x, FERRY_POSES.docked.y, FERRY_POSES.docked.z);
  let ferryAngle: number = FERRY_POSES.docked.angle;
  let penguinYaw = -0.16;

  // Reusable scratch vectors/matrices (zero per-frame GC churn)
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpTargetLook = new THREE.Vector3();
  const tmpTargetOffset = new THREE.Vector3();
  const tmpPawnPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpMat = new THREE.Matrix4();
  const projVec = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const highlightSet = new Set<NodeId>();

  // Basis vectors for follow camera orientation
  const followFwd = FOLLOW_OFFSET.clone().negate().normalize();
  const followRight = new THREE.Vector3().crossVectors(followFwd, worldUp).normalize();
  const followUp = new THREE.Vector3().crossVectors(followRight, followFwd).normalize();

  function applyCamera(): void {
    const aspect = cssWidth / cssHeight;
    camera.left = -camHalfH * aspect;
    camera.right = camHalfH * aspect;
    camera.top = camHalfH;
    camera.bottom = -camHalfH;
    camera.position.copy(camLook).add(camOffset);
    camera.lookAt(camLook);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function resize(w: number, h: number, pixelRatio: number): void {
    cssWidth = Math.max(1, Math.round(w));
    cssHeight = Math.max(1, Math.round(h));
    const dpr = Math.min(Math.max(pixelRatio || 1, 1), 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(cssWidth, cssHeight);
    applyCamera();
  }

  function setPlaneOrientationFromTangent(tangent: THREE.Vector3, bankAngle: number): void {
    // Plane local axes: +X = forward (nose), +Y = up, +Z = right wing
    tmpFwd.copy(tangent).normalize();
    tmpRight.crossVectors(tmpFwd, worldUp);
    if (tmpRight.lengthSq() < 1e-5) {
      tmpRight.set(0, 0, 1);
    } else {
      tmpRight.normalize();
    }
    tmpUp.crossVectors(tmpRight, tmpFwd).normalize();
    tmpMat.makeBasis(tmpFwd, tmpUp, tmpRight);
    plane.root.quaternion.setFromRotationMatrix(tmpMat);
    if (Math.abs(bankAngle) > 1e-4) {
      tmpQuat.setFromAxisAngle(tmpFwd, bankAngle);
      plane.root.quaternion.premultiply(tmpQuat);
    }
  }

  function update(frame: Frame): void {
    const nowSec = frame.now * 0.001;
    const rawDt = initialized ? (frame.now - lastNow) * 0.001 : 0;
    const dt = clamp(rawDt, 0, 0.1);
    lastNow = frame.now;
    const reduced = frame.reduced;
    const damp = initialized && !reduced ? 1 - Math.exp(-7.0 * dt) : 1;

    // 1. Ambient world motion (suppressed under reduced motion)
    if (reduced) {
      world.rippleDriftGroup.position.set(0, 0, 0);
      world.windsockPivot.rotation.set(0, 0.31, 0);
      world.flagClothPivot.rotation.set(0, 0, 0);
      for (const b of world.buoyGroups) b.position.y = 0;
    } else {
      world.rippleDriftGroup.position.x = Math.sin(nowSec * 0.55) * 0.22;
      world.rippleDriftGroup.position.z = Math.cos(nowSec * 0.42) * 0.08;
      world.windsockPivot.rotation.y = 0.31 + Math.sin(nowSec * 3.1) * 0.16;
      world.windsockPivot.rotation.z = Math.sin(nowSec * 4.7) * 0.06;
      world.flagClothPivot.rotation.y = Math.sin(nowSec * 2.8) * 0.18;
      for (let i = 0; i < world.buoyGroups.length; i++) {
        world.buoyGroups[i].position.y = Math.sin(nowSec * 2.1 + i * 1.9) * 0.028;
      }
      const beaconMat = world.lighthouseBeacon.material as THREE.MeshStandardMaterial;
      beaconMat.emissiveIntensity = 0.32 + Math.sin(nowSec * 2.4) * 0.16;
    }

    // 2. Highlighted nodes & edges (outgoing choices from current position + active event tile)
    highlightSet.clear();
    for (const id of frame.highlights) highlightSet.add(id);

    const pulseScale = reduced ? 1 : 1 + Math.sin(nowSec * 4.5) * 0.05;
    for (const id of Object.keys(world.tileVisuals) as NodeId[]) {
      const tv = world.tileVisuals[id];
      const isHighlighted = highlightSet.has(id);
      const isEventTile = Boolean(frame.event) && id === frame.position;
      tv.haloGroup.visible = isHighlighted || isEventTile;
      if (tv.haloGroup.visible) {
        tv.haloRing.scale.setScalar(pulseScale);
      }
      tv.midMesh.material = isHighlighted ? tv.highlightMidMat : tv.defaultMidMat;
      tv.topMesh.material = isHighlighted ? tv.highlightTopMat : tv.defaultTopMat;
    }

    for (const ev of world.edgeVisuals) {
      const active = !frame.travel && ev.from === frame.position && highlightSet.has(ev.to);
      ev.baseMesh.material = active ? world.activeEdgeBaseMat : ev.defaultBaseMat;
      ev.runnerMesh.material = active ? world.activeEdgeRunnerMat : ev.defaultRunnerMat;
      ev.arrowMesh.material = active ? world.activeEdgeArrowMat : ev.defaultArrowMat;
    }

    const ferryHighlighted =
      !frame.travel && frame.position === 'P' && highlightSet.has('J') && frame.ferry !== 'departed';
    const ferryLaneMat = ferryHighlighted
      ? world.ferryLaneActiveMat
      : frame.ferry === 'departed'
        ? world.ferryLaneDimMat
        : world.ferryLaneDefaultMat;
    for (const m of world.ferryLaneMeshes) m.material = ferryLaneMat;

    const airHighlighted = !frame.travel && frame.position === 'X' && highlightSet.has('Z') && frame.hasAir;
    const airLaneMat = airHighlighted
      ? world.airLaneActiveMat
      : !frame.hasAir
        ? world.airLaneDimMat
        : world.airLaneDefaultMat;
    for (const m of world.airLaneMeshes) m.material = airLaneMat;

    // 3. Ferry & Cargo Plane & Single Penguin positioning
    const travel = frame.travel;
    const basePawnScale = frame.shot === 'overview' ? 1.15 : 1.0;

    // Reset penguin local body pose before travel/idle modifiers
    penguin.body.position.set(0, 0, 0);
    penguin.body.rotation.set(0, 0, 0);
    penguin.body.scale.set(1, 1, 1);
    penguin.leftWing.rotation.z = -0.44;
    penguin.rightWing.rotation.z = 0.44;
    penguin.scarfTail.rotation.set(0, 0, 0);

    // 3a. Update Ferry pose
    if (travel && travel.kind === 'ferry') {
      const p = clamp01(travel.progress);
      const sailU = p < 0.18 ? 0 : p > 0.82 ? 1 : easeInOutCubic((p - 0.18) / 0.64);
      ferryCurve.getPoint(sailU, ferryPos);
      ferryCurve.getTangent(sailU, tmpA);
      ferryAngle = Math.atan2(tmpA.x, tmpA.z);
      ferry.root.position.copy(ferryPos);
      ferry.root.rotation.y = ferryAngle;
      ferry.hullGroup.position.y = reduced ? 0 : Math.sin(nowSec * 5.2) * 0.032;
      ferry.hullGroup.rotation.z = reduced ? 0 : Math.sin(nowSec * 3.8) * 0.045;
      ferry.wakeGroup.visible = p >= 0.18 && p <= 0.86;
    } else {
      const targetPose = FERRY_POSES[frame.ferry];
      const ferryDamp = initialized && !reduced ? 1 - Math.exp(-5.0 * dt) : 1;
      ferryPos.x = lerp(ferryPos.x, targetPose.x, ferryDamp);
      ferryPos.y = targetPose.y;
      ferryPos.z = lerp(ferryPos.z, targetPose.z, ferryDamp);
      ferryAngle = lerpAngle(ferryAngle, targetPose.angle, ferryDamp);
      ferry.root.position.copy(ferryPos);
      ferry.root.rotation.y = ferryAngle;
      const bobAmp = frame.ferry === 'docked' ? 0.025 : 0.018;
      ferry.hullGroup.position.y = reduced ? 0 : Math.sin(nowSec * 2.2) * bobAmp;
      ferry.hullGroup.rotation.z = reduced ? 0 : Math.sin(nowSec * 1.6) * 0.028;
      ferry.wakeGroup.visible = frame.ferry === 'departed';
    }

    // Ferry funnel smoke animation
    const smokeActive = frame.ferry === 'docked' || (travel && travel.kind === 'ferry');
    for (const puff of ferry.smokePuffs) {
      if (reduced) {
        puff.mesh.position.copy(puff.basePos);
        puff.mesh.scale.copy(puff.baseScale).multiplyScalar(smokeActive ? 1 : 0.72);
      } else {
        const speed = travel?.kind === 'ferry' ? 1.15 : smokeActive ? 0.65 : 0.3;
        const cycle = (nowSec * speed + puff.phase) % 1;
        puff.mesh.position.set(
          puff.basePos.x + cycle * 0.12,
          puff.basePos.y + cycle * 0.28,
          puff.basePos.z - cycle * 0.14,
        );
        const s = (smokeActive ? 1 : 0.7) * (0.65 + Math.sin(cycle * Math.PI) * 0.55);
        puff.mesh.scale.copy(puff.baseScale).multiplyScalar(s);
      }
    }
    ferry.root.updateMatrixWorld(true);

    // 3b. Update Cargo Plane pose
    if (travel && travel.kind === 'air') {
      const p = clamp01(travel.progress);
      plane.root.visible = true;
      plane.airframe.position.set(0, 0, 0);
      plane.airframe.rotation.set(0, 0, 0);

      if (p < 0.16) {
        plane.root.position.copy(plane.parkedPosition);
        plane.root.quaternion.copy(plane.parkedQuaternion);
        plane.root.scale.setScalar(plane.parkedScale);
        if (!reduced) {
          plane.airframe.position.y = Math.sin(nowSec * 32) * 0.012;
        }
      } else if (p <= 0.84) {
        const flightU = easeInOutSine((p - 0.16) / 0.68);
        airCurve.getPoint(flightU, plane.root.position);
        airCurve.getTangent(flightU, tmpA);
        const bank = reduced ? 0 : Math.sin(flightU * Math.PI) * 0.22;
        setPlaneOrientationFromTangent(tmpA, bank);
        plane.root.scale.setScalar(plane.parkedScale);
      } else {
        const departU = easeInOutQuad((p - 0.84) / 0.16);
        plane.root.position.lerpVectors(airDropHover, airFlyAwayEnd, departU);
        tmpA.subVectors(airFlyAwayEnd, airDropHover).normalize();
        setPlaneOrientationFromTangent(tmpA, reduced ? 0 : -0.18);
        plane.root.scale.setScalar(plane.parkedScale * (1 - departU * 0.45));
      }
    } else {
      plane.root.visible = frame.hasAir;
      plane.root.position.copy(plane.parkedPosition);
      plane.root.quaternion.copy(plane.parkedQuaternion);
      plane.root.scale.setScalar(plane.parkedScale);
      plane.airframe.position.set(0, 0, 0);
      plane.airframe.rotation.set(0, 0, 0);
    }
    plane.root.updateMatrixWorld(true);

    // 3c. Update Single Penguin pose
    if (!travel) {
      const [px, pz] = NODES[frame.position];
      tmpPawnPos.set(px, TILE_TOP_Y, pz);
      penguin.root.position.copy(tmpPawnPos);
      penguinYaw = lerpAngle(penguinYaw, -0.16, damp);
      penguin.root.rotation.set(0, penguinYaw, 0);
      penguin.root.scale.setScalar(basePawnScale);

      if (!reduced) {
        penguin.body.position.y = Math.abs(Math.sin(nowSec * 2.6)) * 0.05;
        penguin.body.rotation.z = Math.sin(nowSec * 1.9) * 0.03;
        penguin.scarfTail.rotation.x = Math.sin(nowSec * 3.4) * 0.1;
      }
    } else if (travel.kind === 'walk') {
      const p = clamp01(travel.progress);
      const [fx, fz] = NODES[travel.from];
      const [tx, tz] = NODES[travel.to];
      const moveU = easeInOutQuad(p);
      const hopHeight = reduced ? 0.12 : 0.72;
      const hopY = Math.sin(p * Math.PI) * hopHeight;

      tmpPawnPos.set(lerp(fx, tx, moveU), TILE_TOP_Y + hopY, lerp(fz, tz, moveU));
      penguin.root.position.copy(tmpPawnPos);

      const moveHeading = Math.atan2(tx - fx, tz - fz);
      penguinYaw = moveHeading;
      penguin.root.rotation.set(0, moveHeading, 0);
      penguin.root.scale.setScalar(basePawnScale);

      if (!reduced) {
        const stretch = Math.sin(p * Math.PI);
        const sy = 1 + stretch * 0.14 - Math.sin(p * Math.PI * 2) * 0.04;
        const sxz = 1 / Math.sqrt(sy);
        penguin.body.scale.set(sxz, sy, sxz);
        penguin.body.rotation.x = stretch * 0.18;
        penguin.leftWing.rotation.z = -0.44 - stretch * 0.52;
        penguin.rightWing.rotation.z = 0.44 + stretch * 0.52;
        penguin.scarfTail.rotation.x = 0.25 + stretch * 0.35;
      }
    } else if (travel.kind === 'ferry') {
      const p = clamp01(travel.progress);
      const [fx, fz] = NODES[travel.from];
      const [tx, tz] = NODES[travel.to];
      ferry.deckAnchor.getWorldPosition(tmpB);
      const rideScale = 0.74;

      if (p < 0.18) {
        const u = easeInOutQuad(p / 0.18);
        const hopY = Math.sin(u * Math.PI) * (reduced ? 0.15 : 0.58);
        tmpPawnPos.set(lerp(fx, tmpB.x, u), lerp(TILE_TOP_Y, tmpB.y, u) + hopY, lerp(fz, tmpB.z, u));
        penguin.root.position.copy(tmpPawnPos);
        penguinYaw = Math.atan2(tmpB.x - fx, tmpB.z - fz);
        penguin.root.rotation.set(0, penguinYaw, 0);
        penguin.root.scale.setScalar(lerp(basePawnScale, rideScale, u));
      } else if (p <= 0.82) {
        tmpPawnPos.copy(tmpB);
        penguin.root.position.copy(tmpPawnPos);
        penguinYaw = ferryAngle;
        penguin.root.rotation.set(0, ferryAngle, ferry.hullGroup.rotation.z);
        penguin.root.scale.setScalar(rideScale);
        if (!reduced) {
          penguin.scarfTail.rotation.x = 0.35 + Math.sin(nowSec * 8) * 0.14;
        }
      } else {
        const u = easeInOutQuad((p - 0.82) / 0.18);
        const hopY = Math.sin(u * Math.PI) * (reduced ? 0.15 : 0.62);
        tmpPawnPos.set(lerp(tmpB.x, tx, u), lerp(tmpB.y, TILE_TOP_Y, u) + hopY, lerp(tmpB.z, tz, u));
        penguin.root.position.copy(tmpPawnPos);
        penguinYaw = Math.atan2(tx - tmpB.x, tz - tmpB.z);
        penguin.root.rotation.set(0, penguinYaw, 0);
        penguin.root.scale.setScalar(lerp(rideScale, basePawnScale, u));
      }
    } else {
      // travel.kind === 'air'
      const p = clamp01(travel.progress);
      const [fx, fz] = NODES[travel.from];
      const [tx, tz] = NODES[travel.to];
      plane.seatAnchor.getWorldPosition(tmpB);
      const rideScale = 0.58;

      if (p < 0.16) {
        const u = easeInOutQuad(p / 0.16);
        const hopY = Math.sin(u * Math.PI) * (reduced ? 0.15 : 0.65);
        tmpPawnPos.set(lerp(fx, tmpB.x, u), lerp(TILE_TOP_Y, tmpB.y, u) + hopY, lerp(fz, tmpB.z, u));
        penguin.root.position.copy(tmpPawnPos);
        penguinYaw = Math.atan2(tmpB.x - fx, tmpB.z - fz);
        penguin.root.rotation.set(0, penguinYaw, 0);
        penguin.root.scale.setScalar(lerp(basePawnScale, rideScale, u));
      } else if (p <= 0.84) {
        tmpPawnPos.copy(tmpB);
        penguin.root.position.copy(tmpPawnPos);
        // Align penguin to plane orientation, rotated +PI/2 so penguin faces +X nose
        tmpQuat.setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
        penguin.root.quaternion.copy(plane.root.quaternion).multiply(tmpQuat);
        penguin.root.scale.setScalar(rideScale);
        if (!reduced) {
          penguin.leftWing.rotation.z = -0.82;
          penguin.rightWing.rotation.z = 0.82;
          penguin.scarfTail.rotation.x = 0.52 + Math.sin(nowSec * 14) * 0.16;
        }
      } else {
        const u = easeInOutQuad((p - 0.84) / 0.16);
        const dropStart = tmpC.set(airDropHover.x, airDropHover.y + 0.35, airDropHover.z);
        const hopY = Math.sin(u * Math.PI) * (reduced ? 0.12 : 0.48);
        tmpPawnPos.set(
          lerp(dropStart.x, tx, u),
          lerp(dropStart.y, TILE_TOP_Y, u) + hopY,
          lerp(dropStart.z, tz, u),
        );
        penguin.root.position.copy(tmpPawnPos);
        penguinYaw = -0.16;
        penguin.root.rotation.set(0, penguinYaw, 0);
        penguin.root.scale.setScalar(lerp(rideScale, basePawnScale, u));
      }
    }

    // 4. Landing Event 3D Prop (art: 'crate' | 'marsh' | 'wave' | 'ticket')
    let eventWorldPos: THREE.Vector3 | null = null;
    if (frame.event) {
      const [px, pz] = NODES[frame.position];
      const sideDir = px > 6.5 ? -1 : 1;
      const ex = px + sideDir * 1.18;
      const ez = pz - 0.78;
      const ey = TILE_TOP_Y + 0.24;
      eventProps.root.visible = true;
      eventProps.root.position.set(ex, ey, ez);

      for (const artKey of Object.keys(eventProps.props) as (keyof typeof eventProps.props)[]) {
        eventProps.props[artKey].visible = artKey === frame.event.art;
      }

      if (reduced) {
        eventProps.stage.position.y = 0;
        eventProps.stage.rotation.y = -0.22;
        eventProps.sparkles.rotation.y = 0;
      } else {
        eventProps.stage.position.y = Math.sin(nowSec * 2.5) * 0.08;
        eventProps.stage.rotation.y = -0.22 + Math.sin(nowSec * 1.2) * 0.14;
        eventProps.sparkles.rotation.y = nowSec * 0.7;
      }
      eventWorldPos = tmpC.set(ex, ey + 0.5, ez);
    } else {
      eventProps.root.visible = false;
    }

    // 5. Dynamic Camera Target (Overview vs Follow + 375px narrow screen guarantee)
    const aspect = cssWidth / cssHeight;
    const overviewHalfH = Math.max(OVERVIEW_MIN_HALF_H, OVERVIEW_MIN_HALF_W / aspect);
    let targetHalfH = overviewHalfH;

    if (frame.shot === 'overview') {
      tmpTargetLook.copy(OVERVIEW_LOOK);
      tmpTargetOffset.copy(OVERVIEW_OFFSET);
      targetHalfH = overviewHalfH;
    } else {
      tmpTargetOffset.copy(FOLLOW_OFFSET);

      const isNarrow = aspect < 0.9;
      let baseHalfH = isNarrow
        ? Math.max(5.8, 3.85 / aspect)
        : frame.event
          ? 4.75
          : 5.35;

      // Gather key points that MUST remain inside the safe camera viewport
      const poi: THREE.Vector3[] = [new THREE.Vector3(tmpPawnPos.x, TILE_TOP_Y, tmpPawnPos.z)];
      if (travel) {
        const [fx, fz] = NODES[travel.from];
        const [tx, tz] = NODES[travel.to];
        poi.push(new THREE.Vector3(fx, TILE_TOP_Y, fz), new THREE.Vector3(tx, TILE_TOP_Y, tz));
        if (travel.kind === 'ferry' || travel.kind === 'air') {
          baseHalfH = Math.max(baseHalfH, isNarrow ? 7.4 : 6.0);
        }
      }
      for (const hid of frame.highlights) {
        const [hx, hz] = NODES[hid];
        poi.push(new THREE.Vector3(hx, TILE_TOP_Y, hz));
      }
      if (eventWorldPos) {
        poi.push(eventWorldPos.clone());
      }

      // Project POI into follow-camera screen space relative to pawn
      const anchor = poi[0];
      let minR = 0;
      let maxR = 0;
      let minU = 0;
      let maxU = 0;
      for (let i = 1; i < poi.length; i++) {
        tmpA.subVectors(poi[i], anchor);
        const rCoord = tmpA.dot(followRight);
        const uCoord = tmpA.dot(followUp);
        if (rCoord < minR) minR = rCoord;
        if (rCoord > maxR) maxR = rCoord;
        if (uCoord < minU) minU = uCoord;
        if (uCoord > maxU) maxU = uCoord;
      }

      // Bias look target smoothly toward centroid of pawn + highlighted branches
      const shiftR = (minR + maxR) * 0.5;
      const shiftU = (minU + maxU) * 0.5;
      // Convert screen-plane shift back to ground-plane offset along right & projected forward
      tmpTargetLook.set(tmpPawnPos.x, 0.48, tmpPawnPos.z);
      tmpTargetLook.addScaledVector(followRight, shiftR * 0.85);
      // Approximate ground-plane shift along Z/X for vertical screen framing
      const upGroundX = followUp.x;
      const upGroundZ = followUp.z;
      const upGroundLen = Math.hypot(upGroundX, upGroundZ) || 1;
      tmpTargetLook.x += (upGroundX / upGroundLen) * shiftU * 0.9;
      tmpTargetLook.z += (upGroundZ / upGroundLen) * shiftU * 0.9;

      // Guarantee generous padding around penguin + all highlighted nodes even at 375px
      const padX = frame.highlights.length > 0 ? 1.45 : 1.1;
      const padY = frame.highlights.length > 0 ? 1.65 : 1.3;
      const neededHalfW = (maxR - minR) * 0.5 + padX;
      const neededHalfH = (maxU - minU) * 0.5 + padY;
      const safeX = 0.84;
      const safeY = 0.66;
      const reqHalfH = Math.max(neededHalfH / safeY, neededHalfW / safeX / aspect);

      if (frame.dice) {
        baseHalfH = Math.max(baseHalfH, isNarrow ? 7.0 : 5.5);
      }

      targetHalfH = Math.min(overviewHalfH, Math.max(baseHalfH, reqHalfH));
      tmpTargetLook.x = clamp(tmpTargetLook.x, -11.4, 11.2);
      tmpTargetLook.z = clamp(tmpTargetLook.z, -6.4, 5.8);
    }

    camLook.lerp(tmpTargetLook, damp);
    camOffset.lerp(tmpTargetOffset, damp);
    camHalfH = lerp(camHalfH, targetHalfH, damp);
    applyCamera();

    // 6. Die Animation (always lands on exact pips; supports reduced motion)
    if (frame.dice) {
      const p = clamp01(frame.dice.progress);
      const val = clamp(Math.round(frame.dice.value), 1, 6);
      const [tx, ty, tz] = DIE_FACE_ROTATIONS[val];

      die.root.visible = true;
      const dieScale = clamp(camHalfH * 0.135, 0.72, 1.12);
      const hoverHeight = 2.85 + (reduced ? 0 : Math.sin(Math.min(1, p / 0.78) * Math.PI) * 0.85);

      // Anchor die above pawn (or hero center-left in overview matching roll.png aesthetics)
      if (frame.shot === 'overview' && frame.position === 'A' && !travel) {
        die.root.position.set(tmpPawnPos.x + 2.25, TILE_TOP_Y + hoverHeight - 0.15, tmpPawnPos.z - 0.75);
      } else {
        die.root.position.set(tmpPawnPos.x, tmpPawnPos.y + hoverHeight, tmpPawnPos.z);
      }

      // Align die pivot to camera with a slight tactile 3D tilt so bevels read clearly
      die.pivot.quaternion.copy(camera.quaternion);
      die.pivot.rotateX(-0.14);
      die.pivot.rotateY(0.16);

      if (reduced) {
        die.cube.rotation.set(tx, ty, tz);
        die.root.scale.setScalar(dieScale);
        die.flourishes.visible = false;
      } else {
        const spinPhase = Math.min(1, p / 0.78);
        const rem = Math.pow(1 - spinPhase, 3);
        die.cube.rotation.set(
          tx + rem * Math.PI * 4,
          ty + rem * Math.PI * 6,
          tz + rem * Math.PI * 2,
        );

        let scaleMult = 1;
        if (p < 0.12) {
          scaleMult = 0.65 + (p / 0.12) * 0.4;
        } else if (p >= 0.78) {
          const settleU = (p - 0.78) / 0.22;
          scaleMult = 1 + Math.sin(settleU * Math.PI) * 0.14;
        }
        die.root.scale.setScalar(dieScale * scaleMult);

        die.flourishes.visible = true;
        die.flourishes.rotation.y = p * Math.PI * 2.5;
        die.flourishes.scale.setScalar(0.85 + Math.sin(p * Math.PI) * 0.25);
      }
    } else {
      die.root.visible = false;
    }

    initialized = true;
  }

  function project(node: NodeId, above = 0): { x: number; y: number; visible: boolean } {
    const [nx, nz] = NODES[node];
    projVec.set(nx, TILE_TOP_Y + above, nz);
    projVec.project(camera);
    const x = (projVec.x + 1) * 0.5 * cssWidth;
    const y = (1 - projVec.y) * 0.5 * cssHeight;
    const visible =
      projVec.z >= -1 &&
      projVec.z <= 1 &&
      projVec.x >= -1 &&
      projVec.x <= 1 &&
      projVec.y >= -1 &&
      projVec.y <= 1;
    return { x, y, visible };
  }

  function dispose(): void {
    res.dispose();
    renderer.dispose();
  }

  // Initialize camera transform immediately so project() works even before first update()
  applyCamera();

  return {
    renderer,
    scene,
    camera,
    resize,
    update,
    project,
    dispose,
  };
}

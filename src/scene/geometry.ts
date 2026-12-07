import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Point2, Point3 } from './boardData';

export interface SeededRng {
  next(): number;
  range(min: number, max: number): number;
}

export function createSeededRng(seed = 20261207): SeededRng {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
  };
}

export class StageResources {
  private readonly standardMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly basicMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();

  readonly unitSphere: THREE.SphereGeometry;
  readonly unitCircle: THREE.CircleGeometry;

  constructor() {
    this.unitSphere = this.trackGeo(new THREE.SphereGeometry(1, 16, 12));
    this.unitCircle = this.trackGeo(new THREE.CircleGeometry(1, 32));
  }

  trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.add(geo);
    return geo;
  }

  releaseTempGeo(geo: THREE.BufferGeometry): void {
    if (geo === this.unitSphere || geo === this.unitCircle) return;
    if (this.geometries.delete(geo)) {
      geo.dispose();
    }
  }

  trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.add(mat);
    return mat;
  }

  trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.add(tex);
    return tex;
  }

  material(color: string, roughness = 0.64): THREE.MeshStandardMaterial {
    const key = `${color}|${roughness}`;
    const existing = this.standardMaterials.get(key);
    if (existing) return existing;
    const mat = this.trackMat(new THREE.MeshStandardMaterial({ color, roughness }));
    this.standardMaterials.set(key, mat);
    return mat;
  }

  clearMat(color: string, opacity: number): THREE.MeshBasicMaterial {
    const key = `${color}|${opacity}`;
    const existing = this.basicMaterials.get(key);
    if (existing) return existing;
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
    );
    this.basicMaterials.set(key, mat);
    return mat;
  }

  emissiveMat(
    color: string,
    emissive: string,
    emissiveIntensity = 0.35,
    roughness = 0.42,
  ): THREE.MeshStandardMaterial {
    const key = `em|${color}|${emissive}|${emissiveIntensity}|${roughness}`;
    const existing = this.standardMaterials.get(key);
    if (existing) return existing;
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity,
        roughness,
      }),
    );
    this.standardMaterials.set(key, mat);
    return mat;
  }

  labelMaterial(text: string, fill = '#fff4d3', weight = 850): THREE.MeshBasicMaterial {
    const key = `lbl|${text}|${fill}|${weight}`;
    const existing = this.basicMaterials.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = fill;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${weight} 78px -apple-system, BlinkMacSystemFont, "PingFang SC", system-ui, sans-serif`;
      ctx.fillText(text, 128, 65, 245);
    }
    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.basicMaterials.set(key, mat);
    return mat;
  }

  dispose(): void {
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
    this.standardMaterials.clear();
    this.basicMaterials.clear();
  }
}

export function resolveMaterial(
  res: StageResources,
  color: string | THREE.Material,
): THREE.Material {
  return typeof color === 'string' ? res.material(color) : color;
}

export function addMesh(
  res: StageResources,
  geo: THREE.BufferGeometry,
  color: string | THREE.Material,
  parent: THREE.Object3D,
  at: Point3 = [0, 0, 0],
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  res.trackGeo(geo);
  const mesh = new THREE.Mesh(geo, resolveMaterial(res, color));
  mesh.position.set(at[0], at[1], at[2]);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

export function addBox(
  res: StageResources,
  parent: THREE.Object3D,
  color: string | THREE.Material,
  at: Point3,
  size: Point3,
  bevel = 0.055,
  castShadow = true,
): THREE.Mesh {
  const r = Math.min(bevel, size[0] * 0.46, size[1] * 0.46, size[2] * 0.46);
  const geo = new RoundedBoxGeometry(size[0], size[1], size[2], 1, r);
  return addMesh(res, geo, color, parent, at, castShadow);
}

export function addBall(
  res: StageResources,
  parent: THREE.Object3D,
  color: string | THREE.Material,
  at: Point3,
  scale: Point3,
  castShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(res.unitSphere, resolveMaterial(res, color));
  m.position.set(at[0], at[1], at[2]);
  m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function addCyl(
  res: StageResources,
  parent: THREE.Object3D,
  color: string | THREE.Material,
  at: Point3,
  radiusTop: number,
  height: number,
  radiusBottom = radiusTop,
  sides = 24,
  castShadow = true,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, sides);
  return addMesh(res, geo, color, parent, at, castShadow);
}

export function addGroup(
  parent: THREE.Object3D,
  x = 0,
  y = 0,
  z = 0,
  angle = 0,
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = angle;
  parent.add(group);
  return group;
}

export function addPlank(
  res: StageResources,
  a: Point2,
  b: Point2,
  y: number,
  width: number,
  color: string | THREE.Material,
  parent: THREE.Object3D,
  depth = 0.08,
  castShadow = true,
): THREE.Mesh {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const m = addBox(
    res,
    parent,
    color,
    [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2],
    [width, depth, Math.hypot(dx, dz) + 0.05],
    0.02,
    castShadow,
  );
  m.rotation.y = Math.atan2(dx, dz);
  return m;
}

export function addFlatCircle(
  res: StageResources,
  parent: THREE.Object3D,
  color: string | THREE.Material,
  at: Point3,
  rx: number,
  rz: number,
): THREE.Mesh {
  const m = new THREE.Mesh(res.unitCircle, resolveMaterial(res, color));
  m.position.set(at[0], at[1], at[2]);
  m.rotation.x = -Math.PI / 2;
  m.scale.set(rx, rz, 1);
  m.castShadow = false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function addStroke(
  res: StageResources,
  parent: THREE.Object3D,
  points: readonly Point3[],
  color: string | THREE.Material,
  radius = 0.03,
  smooth = true,
): THREE.Mesh {
  const pts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve: THREE.Curve<THREE.Vector3> = smooth
    ? new THREE.CatmullRomCurve3(pts)
    : new THREE.LineCurve3(pts[0], pts[pts.length - 1]);
  const tubularSegments = Math.max(4, smooth ? points.length * 5 : 2);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, 6, false);
  return addMesh(res, geo, color, parent, [0, 0, 0], false, true);
}

export function makeOrganicShape(points: readonly Point2[], spread = 1): THREE.Shape {
  let cx = 0;
  let cz = 0;
  for (const [x, z] of points) {
    cx += x;
    cz += z;
  }
  cx /= points.length;
  cz /= points.length;

  const pts: [number, number][] = points.map(([x, z]) => [
    cx + (x - cx) * spread,
    -(cz + (z - cz) * spread),
  ]);
  const shape = new THREE.Shape();
  const mid = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const start = mid(pts[pts.length - 1], pts[0]);
  shape.moveTo(start[0], start[1]);
  for (let i = 0; i < pts.length; i++) {
    const next = pts[(i + 1) % pts.length];
    const m = mid(pts[i], next);
    shape.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  return shape;
}

export function addFlatShape(
  res: StageResources,
  parent: THREE.Object3D,
  points: readonly Point2[],
  scale: number,
  y: number,
  color: string | THREE.Material,
): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(makeOrganicShape(points, scale), 24);
  const m = addMesh(res, geo, color, parent, [0, y, 0], false, true);
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function addIslandLayer(
  res: StageResources,
  parent: THREE.Object3D,
  points: readonly Point2[],
  scale: number,
  y: number,
  depth: number,
  color: string | THREE.Material,
  bevel: number,
): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(makeOrganicShape(points, scale), {
    depth,
    curveSegments: 14,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  const m = addMesh(res, geo, color, parent, [0, y, 0], true, true);
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function addPrintFlat(
  res: StageResources,
  parent: THREE.Object3D,
  text: string,
  at: Point3,
  w: number,
  h: number,
  color: string,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, h);
  const m = addMesh(res, geo, res.labelMaterial(text, color), parent, at, false, false);
  m.rotation.x = -Math.PI / 2;
  return m;
}

/**
 * Merges all static Mesh descendants of `sourceRoot` grouped by (material, castShadow, receiveShadow)
 * into minimal draw-call meshes attached to `targetParent`. Significantly reduces draw calls on
 * Mac and mobile GPUs without altering silhouettes or shading.
 */
export function bakeStaticGroup(
  res: StageResources,
  sourceRoot: THREE.Object3D,
  targetParent: THREE.Object3D,
): THREE.Group {
  sourceRoot.updateMatrixWorld(true);

  type Bucket = {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geos: THREE.BufferGeometry[];
  };
  const buckets = new Map<string, Bucket>();
  const passthrough: THREE.Mesh[] = [];
  const consumedGeos = new Set<THREE.BufferGeometry>();

  sourceRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      passthrough.push(obj);
      return;
    }
    const mat = obj.material;
    // Skip textured materials (e.g. label planes) so UVs stay untouched & crisp
    if ('map' in mat && (mat as THREE.MeshBasicMaterial).map) {
      passthrough.push(obj);
      return;
    }

    const cloned = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    cloned.applyMatrix4(obj.matrixWorld);
    consumedGeos.add(obj.geometry);

    // Normalize attributes so mergeGeometries never fails across Box / Cylinder / Extrude / Tube
    if (!cloned.getAttribute('normal')) {
      cloned.computeVertexNormals();
    }
    for (const attrName of Object.keys(cloned.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal') {
        cloned.deleteAttribute(attrName);
      }
    }

    const key = `${mat.uuid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material: mat,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        geos: [],
      };
      buckets.set(key, bucket);
    }
    bucket.geos.push(cloned);
  });

  const bakedGroup = new THREE.Group();
  bakedGroup.name = 'BakedStaticWorld';

  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geos, false);
    for (const g of bucket.geos) g.dispose();
    if (!merged) continue;
    res.trackGeo(merged);
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    bakedGroup.add(mesh);
  }

  for (const mesh of passthrough) {
    const clone = mesh.clone();
    clone.matrixAutoUpdate = true;
    mesh.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
    bakedGroup.add(clone);
  }

  for (const geo of consumedGeos) {
    res.releaseTempGeo(geo);
  }

  targetParent.add(bakedGroup);
  return bakedGroup;
}

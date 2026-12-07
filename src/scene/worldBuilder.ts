import * as THREE from 'three';
import type { NodeId } from '../game/contracts';
import {
  AIR_LANE_POINTS,
  BASE_Y,
  EAST_ISLAND,
  FERRY_LANE_POINTS,
  GOAL_ISLAND,
  MARSH_POLY,
  NODES,
  PALETTE,
  ROAD_PATHS,
  RUNWAY_POSE,
  SPECIAL_TILES,
  WEST_ISLAND,
} from './boardData';
import {
  StageResources,
  addBall,
  addBox,
  addCyl,
  addFlatCircle,
  addFlatShape,
  addGroup,
  addIslandLayer,
  addMesh,
  addPlank,
  addPrintFlat,
  addStroke,
  bakeStaticGroup,
  createSeededRng,
} from './geometry';

export interface EdgeVisual {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly baseMesh: THREE.Mesh;
  readonly runnerMesh: THREE.Mesh;
  readonly arrowMesh: THREE.Mesh;
  readonly defaultBaseMat: THREE.Material;
  readonly defaultRunnerMat: THREE.Material;
  readonly defaultArrowMat: THREE.Material;
}

export interface TileVisual {
  readonly id: NodeId;
  readonly haloGroup: THREE.Group;
  readonly haloRing: THREE.Mesh;
  readonly midMesh: THREE.Mesh;
  readonly topMesh: THREE.Mesh;
  readonly defaultMidMat: THREE.Material;
  readonly defaultTopMat: THREE.Material;
  readonly highlightMidMat: THREE.Material;
  readonly highlightTopMat: THREE.Material;
}

export interface WorldHandles {
  readonly root: THREE.Group;
  readonly edgeVisuals: readonly EdgeVisual[];
  readonly tileVisuals: Readonly<Record<NodeId, TileVisual>>;
  readonly activeEdgeBaseMat: THREE.Material;
  readonly activeEdgeRunnerMat: THREE.Material;
  readonly activeEdgeArrowMat: THREE.Material;
  readonly ferryLaneMeshes: readonly THREE.Mesh[];
  readonly ferryLaneDefaultMat: THREE.Material;
  readonly ferryLaneActiveMat: THREE.Material;
  readonly ferryLaneDimMat: THREE.Material;
  readonly airLaneMeshes: readonly THREE.Mesh[];
  readonly airLaneDefaultMat: THREE.Material;
  readonly airLaneActiveMat: THREE.Material;
  readonly airLaneDimMat: THREE.Material;
  readonly rippleDriftGroup: THREE.Group;
  readonly windsockPivot: THREE.Group;
  readonly flagClothPivot: THREE.Group;
  readonly lighthouseBeacon: THREE.Mesh;
  readonly buoyGroups: readonly THREE.Group[];
  readonly runwayTransform: {
    readonly position: THREE.Vector3;
    readonly quaternion: THREE.Quaternion;
  };
}

export function buildWorld(res: StageResources): WorldHandles {
  const root = new THREE.Group();
  root.name = 'ArchipelagoWorld';

  const rng = createSeededRng(20261207);
  const r = (a: number, b: number) => rng.range(a, b);

  // Separate container for purely static geometry that will be merged into minimal draw calls
  const staticScratch = new THREE.Group();

  // 1. Ocean plane (oversized so tall portrait overview never reveals horizon seam)
  const water = addMesh(
    res,
    new THREE.PlaneGeometry(320, 320),
    PALETTE.sea,
    root,
    [0, -0.24, 0],
    false,
    true,
  );
  water.rotation.x = -Math.PI / 2;

  // Water ripples split: half static baked, half in a subtle horizontal drift group
  const rippleDriftScratch = new THREE.Group();
  const rippleLightMat = res.clearMat('#b7f1df', 0.35);
  const rippleDarkMat = res.clearMat('#216c85', 0.28);
  for (let i = 0; i < 105; i++) {
    const x = r(-19, 19);
    const z = r(-13, 15);
    const length = r(0.22, 1.1);
    const target = i % 3 === 0 ? rippleDriftScratch : staticScratch;
    addStroke(
      res,
      target,
      [
        [x, -0.216, z],
        [x + length * 0.52, -0.216, z + r(-0.17, 0.17)],
        [x + length, -0.216, z],
      ],
      i % 4 ? rippleLightMat : rippleDarkMat,
      r(0.008, 0.026),
    );
  }
  const rippleDriftGroup = bakeStaticGroup(res, rippleDriftScratch, root);
  rippleDriftGroup.name = 'WaterRippleDrift';

  // 2. Three layered islands
  const islands: readonly [readonly (readonly [number, number])[], string][] = [
    [WEST_ISLAND, PALETTE.top],
    [EAST_ISLAND, PALETTE.eastTop],
    [GOAL_ISLAND, PALETTE.goalTop],
  ];
  for (const [pts, topColor] of islands) {
    addFlatShape(res, staticScratch, pts, 1.18, -0.18, PALETTE.aqua);
    addFlatShape(res, staticScratch, pts, 1.09, -0.15, PALETTE.shoal);
    addIslandLayer(res, staticScratch, pts, 1.015, -0.18, 0.25, PALETTE.stone, 0.12);
    addIslandLayer(res, staticScratch, pts, 1.0, -0.02, 0.4, PALETTE.sand, 0.09);
    addIslandLayer(res, staticScratch, pts, 0.96, 0.35, 0.15, topColor, 0.075);
  }
  addFlatShape(res, staticScratch, GOAL_ISLAND, 0.7, 0.583, PALETTE.goalSnow);

  // 3. Landmark 1: Land Army Marshland (陆军 · 沼泽地)
  addFlatShape(res, staticScratch, MARSH_POLY, 1.08, 0.591, '#b2985c');
  addFlatShape(res, staticScratch, MARSH_POLY, 0.96, 0.596, '#7f9070');
  addFlatShape(res, staticScratch, MARSH_POLY, 0.78, 0.601, '#556e55');

  for (const [x, z, l] of [
    [-10.9, 0.2, 0.32],
    [-10.67, 1.19, 0.4],
    [-10.73, -0.88, 0.48],
    [-10.37, -1.63, 0.45],
    [-9.59, -1.9, 0.43],
    [-9.33, -1.35, 0.37],
    [-8.66, -1.06, 0.33],
    [-9.12, 0.5, 0.22],
  ] as const) {
    addStroke(
      res,
      staticScratch,
      [
        [x, 0.613, z],
        [x + l * 0.49, 0.613, z + 0.025],
        [x + l, 0.613, z],
      ],
      '#91a379',
      0.02,
    );
  }

  const addReedbed = (x: number, z: number, scale: number) => {
    const p = addGroup(staticScratch, x, 0.6, z, r(0, 6));
    p.scale.setScalar(scale);
    for (let i = 0; i < 5; i++) {
      const dx = r(-0.2, 0.19);
      const dz = r(-0.19, 0.18);
      const h = r(0.27, 0.55);
      const bx = r(-0.12, 0.13);
      const bz = r(-0.105, 0.115);
      addStroke(
        res,
        p,
        [
          [dx, 0, dz],
          [dx + bx * 0.25, h * 0.55, dz + bz * 0.25],
          [dx + bx, h, dz + bz],
        ],
        i % 2 ? '#748752' : '#6b814d',
        0.025,
      );
      if (i % 2 === 0) {
        addBall(res, p, '#8e673c', [dx + bx, h, dz + bz], [0.055, 0.105, 0.051]);
      }
    }
  };
  for (const [x, z, scale] of [
    [-11, 1.32, 0.82],
    [-11.11, 0.15, 1],
    [-10.76, -0.96, 0.9],
    [-10.73, -1.81, 0.92],
    [-10.03, -2.09, 0.83],
    [-9.33, -2.29, 0.78],
    [-8.99, -0.66, 0.84],
    [-9.14, 0.6, 0.83],
    [-10.15, 1.62, 0.72],
    [-10.26, 0.618, 0.58],
  ] as const) {
    addReedbed(x, z, scale);
  }

  for (const [x, z, s] of [
    [-10.48, -0.88, 0.21],
    [-10.61, -0.61, 0.15],
    [-10.19, -1.39, 0.19],
    [-9.18, -1.49, 0.17],
    [-10.34, 0.39, 0.18],
    [-9.6, 0.91, 0.15],
  ] as const) {
    addFlatCircle(res, staticScratch, '#a7a858', [x, 0.616, z], s, s * 0.75);
    addFlatCircle(res, staticScratch, '#607858', [x + s * 0.53, 0.619, z - 0.016], s * 0.56, s * 0.25);
    if (s > 0.18) {
      addBall(res, staticScratch, '#e5c696', [x - 0.086, 0.65, z], [0.038, 0.032, 0.044]);
    }
  }

  const stump = addGroup(staticScratch, -10.84, 0.61, -1.55, 0.37);
  const stumpTrunk = addCyl(res, stump, '#745b45', [0, 0.3, 0], 0.13, 0.61, 0.25, 9);
  stumpTrunk.rotation.z = 0.23;
  const stumpTop = addCyl(res, stump, '#b28a56', [-0.068, 0.605, 0], 0.105, 0.043, 0.13, 9);
  stumpTop.rotation.z = 0.23;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * i) / 2;
    addStroke(
      res,
      stump,
      [
        [0, 0.29, 0],
        [Math.cos(a) * 0.22, 0.16, Math.sin(a) * 0.22],
        [Math.cos(a) * 0.44, 0.014, Math.sin(a) * 0.44],
      ],
      '#796044',
      0.064,
    );
  }

  // 4. Roads, Bridges, Wetland Boardwalks, and Dynamic Edge Visuals
  const edgeVisuals: EdgeVisual[] = [];
  const activeEdgeBaseMat = res.emissiveMat('#fff0a4', '#ffb830', 0.22, 0.5);
  const activeEdgeRunnerMat = res.emissiveMat('#f29b37', '#e67e22', 0.18, 0.5);
  const activeEdgeArrowMat = res.emissiveMat('#fff4c2', '#ffd86b', 0.3, 0.4);

  const dynamicEdgesGroup = addGroup(root);
  dynamicEdgesGroup.name = 'DynamicRoadEdges';

  for (const path of ROAD_PATHS) {
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1];
      const to = path[i];
      const a = NODES[from];
      const b = NODES[to];
      const bridge = from === 'Z' || from.startsWith('E') || from === 'L5';
      const wetland = from === 'L1' || from === 'L2';

      if (bridge) {
        const cx = (a[0] + b[0]) / 2;
        const cz = (a[1] + b[1]) / 2;
        addCyl(res, staticScratch, '#e8c6a0', [cx, 0.13, cz], 0.18, 0.71, 0.25, 12);
        addPlank(res, a, b, 0.56, 0.61, '#deb083', staticScratch, 0.2);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const sideX = ((b[1] - a[1]) / len) * 0.31;
        const sideZ = (-(b[0] - a[0]) / len) * 0.31;
        for (const sign of [-1, 1] as const) {
          addPlank(
            res,
            [a[0] + sideX * sign, a[1] + sideZ * sign],
            [b[0] + sideX * sign, b[1] + sideZ * sign],
            0.78,
            0.055,
            '#f5dfaf',
            staticScratch,
            0.08,
          );
        }
      }

      const defaultBaseMat = res.material(wetland ? '#745538' : '#ddad75');
      const defaultRunnerMat = res.material(wetland ? '#a37848' : '#8b614a');
      const defaultArrowMat = res.material('#ffdfb1');

      const baseMesh = addPlank(res, a, b, BASE_Y, 0.53, defaultBaseMat, dynamicEdgesGroup, 0.1, true);
      const runnerMesh = addPlank(
        res,
        a,
        b,
        BASE_Y + 0.07,
        0.37,
        defaultRunnerMat,
        dynamicEdgesGroup,
        0.08,
        false,
      );

      if (wetland) {
        const walk = addGroup(
          staticScratch,
          a[0],
          BASE_Y + 0.1,
          a[1],
          Math.atan2(b[0] - a[0], b[1] - a[1]),
        );
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0.37; t < length - 0.28; t += 0.15) {
          addBox(
            res,
            walk,
            Math.floor(t * 10) % 2 ? '#bc9561' : '#a37b4f',
            [0, 0, t],
            [0.49, 0.045, 0.123],
            0.018,
          );
        }
        for (const side of [-1, 1] as const) {
          addBox(
            res,
            walk,
            '#784e36',
            [0.265 * side, 0.16, length / 2],
            [0.041, 0.068, length - 0.4],
            0.013,
          );
          for (let t = 0.31; t < length - 0.25; t += 0.61) {
            addBox(res, walk, '#835638', [0.265 * side, 0.081, t], [0.07, 0.23, 0.078], 0.019);
          }
        }
      }

      const midX = (a[0] + b[0]) / 2;
      const midZ = (a[1] + b[1]) / 2;
      const arrow = addGroup(
        dynamicEdgesGroup,
        midX,
        0.81,
        midZ,
        Math.atan2(b[0] - a[0], b[1] - a[1]),
      );
      const arrowMesh = addStroke(
        res,
        arrow,
        [
          [-0.1, 0, -0.045],
          [0, 0, 0.055],
          [0.1, 0, -0.045],
        ],
        defaultArrowMat,
        0.024,
      );

      edgeVisuals.push({
        from,
        to,
        baseMesh,
        runnerMesh,
        arrowMesh,
        defaultBaseMat,
        defaultRunnerMat,
        defaultArrowMat,
      });
    }
  }

  // Dashed Ferry Lane & Air Lane (dynamic highlightable)
  const ferryLaneDefaultMat = res.material('#ffe7a0');
  const ferryLaneActiveMat = res.emissiveMat('#fff4b5', '#ffbe4e', 0.45, 0.4);
  const ferryLaneDimMat = res.clearMat('#c9dde3', 0.38);
  const ferryLaneMeshes: THREE.Mesh[] = [];
  const ferryCurve = new THREE.CatmullRomCurve3(
    FERRY_LANE_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  );
  for (let i = 1; i < 16; i += 2) {
    const pA = ferryCurve.getPoint(i / 16);
    const pB = ferryCurve.getPoint((i + 1) / 16);
    ferryLaneMeshes.push(
      addStroke(
        res,
        root,
        [
          [pA.x, pA.y, pA.z],
          [pB.x, pB.y, pB.z],
        ],
        ferryLaneDefaultMat,
        0.034,
        false,
      ),
    );
  }

  const airLaneDefaultMat = res.clearMat('#f0f8ff', 0.76);
  const airLaneActiveMat = res.emissiveMat('#fff5bf', '#ffca57', 0.45, 0.4);
  const airLaneDimMat = res.clearMat('#d3ecf2', 0.28);
  const airLaneMeshes: THREE.Mesh[] = [];
  const airCurve = new THREE.CatmullRomCurve3(
    AIR_LANE_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
  );
  for (let i = 1; i < 18; i += 2) {
    const pA = airCurve.getPoint(i / 18);
    const pB = airCurve.getPoint((i + 1) / 18);
    airLaneMeshes.push(
      addStroke(
        res,
        root,
        [
          [pA.x, pA.y, pA.z],
          [pB.x, pB.y, pB.z],
        ],
        airLaneDefaultMat,
        0.03,
        false,
      ),
    );
  }

  // 5. All 21 Board Tiles + Dynamic Highlight Halos
  const tilesGroup = addGroup(root);
  tilesGroup.name = 'BoardTiles';
  const haloGlowMat = res.clearMat('#fae385', 0.72);
  const haloRingMat = res.emissiveMat('#ffbe4e', '#ffae30', 0.28, 0.45);
  const tileVisuals = {} as Record<NodeId, TileVisual>;

  for (const id of Object.keys(NODES) as NodeId[]) {
    const [x, z] = NODES[id];
    const special = SPECIAL_TILES[id];
    const rad = id === 'A' ? 0.62 : id === 'I' ? 0.57 : special ? 0.5 : 0.4;

    // Highlight halo (hidden by default; shown when node is highlighted or active event)
    const haloGroup = addGroup(tilesGroup, x, 0, z);
    haloGroup.visible = false;
    addFlatCircle(res, haloGroup, haloGlowMat, [0, 0.792, 0], rad + 0.23, rad + 0.23);
    const haloRing = addMesh(
      res,
      new THREE.TorusGeometry(rad + 0.16, 0.035, 9, 36),
      haloRingMat,
      haloGroup,
      [0, 0.808, 0],
      false,
      false,
    );
    haloRing.rotation.x = -Math.PI / 2;

    // Base stone pedestal (static)
    addCyl(res, staticScratch, '#705644', [x, 0.7, z], rad, 0.26, rad * 1.04, 24);

    const defaultMidColor =
      id === 'X' ? '#416783' : id === 'I' ? '#d58b37' : special ? '#347674' : '#bd7f46';
    const defaultTopColor =
      id === 'I'
        ? '#ffe183'
        : id === 'P'
          ? '#f78960'
          : id === 'X'
            ? '#8cc6d0'
            : special
              ? '#78c5a2'
              : '#ffe6b1';

    const defaultMidMat = res.material(defaultMidColor);
    const defaultTopMat = res.material(defaultTopColor);
    // Keep landmark/special tile identity when highlighted, brighten regular tiles to warm gold
    const highlightMidMat = special ? defaultMidMat : res.material('#d18138');
    const highlightTopMat = special ? defaultTopMat : res.material('#ffd677');

    const midMesh = addCyl(
      res,
      tilesGroup,
      defaultMidMat,
      [x, 0.82, z],
      rad * 0.99,
      0.15,
      rad * 1.02,
      20,
      false,
    );
    const topMesh = addCyl(
      res,
      tilesGroup,
      defaultTopMat,
      [x, 0.906, z],
      rad * 0.91,
      0.093,
      rad * 0.96,
      20,
      false,
    );

    if (special && special !== '⚓') {
      addPrintFlat(
        res,
        tilesGroup,
        special,
        [x, 0.957, z],
        rad * 1.5,
        rad * 1.09,
        id === 'I' ? '#685032' : '#2b515e',
      );
    }

    if (id === 'P') {
      const cleat = addGroup(staticScratch, x, 0.966, z);
      addStroke(
        res,
        cleat,
        [
          [0, 0, -0.2],
          [0, 0, 0.13],
        ],
        '#633b41',
        0.035,
        false,
      );
      addStroke(
        res,
        cleat,
        [
          [-0.17, 0, 0.035],
          [0, 0, 0.18],
          [0.17, 0, 0.035],
        ],
        '#633b41',
        0.025,
      );
      const loop = addMesh(
        res,
        new THREE.TorusGeometry(0.055, 0.02, 8, 16),
        '#633b41',
        cleat,
        [0, 0, -0.23],
      );
      loop.rotation.x = -Math.PI / 2;
    }

    tileVisuals[id] = {
      id,
      haloGroup,
      haloRing,
      midMesh,
      topMesh,
      defaultMidMat,
      defaultTopMat,
      highlightMidMat,
      highlightTopMat,
    };
  }

  // 6. Foliage, Rocks, Town Towers & Houses
  const addShrub = (color: string, x: number, y: number, z: number, scale = 1) => {
    const p = addGroup(staticScratch, x, y, z);
    addBall(res, p, color, [0, 0.18 * scale, 0], [0.33 * scale, 0.23 * scale, 0.28 * scale]);
    addBall(
      res,
      p,
      color,
      [0.24 * scale, 0.12 * scale, 0.07 * scale],
      [0.23 * scale, 0.17 * scale, 0.2 * scale],
    );
    addBall(
      res,
      p,
      '#a9d780',
      [-0.21 * scale, 0.12 * scale, 0.03 * scale],
      [0.21 * scale, 0.17 * scale, 0.21 * scale],
    );
  };

  const addPalm = (x: number, z: number, scale = 1) => {
    const p = addGroup(staticScratch, x, 0.6, z, r(0, 6));
    p.scale.setScalar(scale);
    const trunk = addCyl(res, p, '#a06e4c', [0, 0.54, 0], 0.065, 1.14, 0.095, 9);
    trunk.rotation.z = 0.19;
    for (let i = 0; i < 7; i++) {
      const branch = addGroup(p, -0.1, 1.09, 0, i * ((Math.PI * 2) / 7));
      const leaf = addBall(res, branch, i % 2 ? '#5ba878' : '#79bd71', [0, 0.04, 0.31], [0.18, 0.085, 0.45]);
      leaf.rotation.x = 0.27;
    }
    addBall(res, p, '#f2cc74', [-0.07, 1, 0], [0.1, 0.1, 0.1]);
  };

  const addPine = (x: number, z: number, scale = 1, color = '#439c68') => {
    const p = addGroup(staticScratch, x, 0.57, z, r(0, 6));
    p.scale.setScalar(scale);
    addCyl(res, p, '#96634a', [0, 0.28, 0], 0.09, 0.56, 0.115, 10);
    for (let i = 0; i < 3; i++) {
      addCyl(res, p, i % 2 ? '#6eb57a' : color, [0, 0.53 + i * 0.29, 0], 0.02, 0.69, 0.45 - i * 0.09, 9);
    }
  };

  for (const [x, z, sc] of [
    [-11, 3.2, 0.85],
    [-8.8, 5.65, 0.81],
    [-7.8, 5.85, 0.71],
    [-10.85, 6.0, 0.57],
    [-7.2, 0.16, 0.87],
    [-6.3, 0.61, 0.83],
    [-7.16, -0.76, 0.64],
    [-2.3, -2.51, 0.74],
    [3.1, -0.24, 0.76],
    [4.9, -0.28, 0.82],
    [2.1, 2.1, 0.62],
  ] as const) {
    addPalm(x, z, sc);
  }

  for (const [x, z, sc] of [
    [-11, -2.7, 0.79],
    [-10.02, -3.23, 0.95],
    [-9, -3.45, 0.66],
    [-6.2, -3.28, 0.66],
    [-5.14, -2.76, 0.56],
    [0.42, -1.4, 0.76],
    [1.24, -2.47, 0.66],
    [3.28, -3.26, 0.77],
    [4.23, -3.08, 0.55],
    [10.38, -6.16, 0.9],
    [11.25, -5.8, 0.73],
    [10.95, -4.24, 0.72],
    [8.46, -5.57, 0.64],
  ] as const) {
    addPine(x, z, sc, x > 7 ? '#4e9c92' : '#439c68');
  }

  for (const [x, z, sc] of [
    [-11.1, 1.4, 0.7],
    [-8, 4.8, 0.7],
    [-6, 4.9, 0.55],
    [-6.4, -0.2, 0.8],
    [-4.4, 1.01, 0.81],
    [1.23, 2.4, 0.7],
    [4.65, 0.55, 0.56],
    [5.3, -1.57, 0.83],
    [9.4, -5.85, 0.66],
    [10.62, -4.12, 0.52],
  ] as const) {
    addShrub('#70ad6a', x, 0.58, z, sc);
  }

  for (const [x, y, z, si] of [
    [-11.7, 0.15, 3.7, 0.26],
    [-11.8, 0.15, 3.96, 0.23],
    [-12, 0.09, -0.98, 0.38],
    [-12.25, 0.09, -0.84, 0.2],
    [-2.72, 0.07, 5.5, 0.27],
    [-2.5, 0.04, 5.66, 0.2],
    [1.1, 0.12, 3.0, 0.28],
    [1.3, 0.07, 3.29, 0.2],
    [5.7, 0.15, 1.43, 0.31],
    [6, 0.02, 1.51, 0.22],
    [11.8, 0.16, -4.8, 0.35],
    [11.98, 0.1, -4.48, 0.23],
  ] as const) {
    const rock = addBall(res, staticScratch, '#a8a08d', [x, y, z], [si, si * 0.58, si * 0.75]);
    rock.rotation.y = r(0, 6);
  }

  const addHouse = (x: number, z: number, scale = 1, color = '#f6d392', roof = '#e65e44') => {
    const p = addGroup(staticScratch, x, 0.6, z, r(-0.3, 0.3));
    p.scale.setScalar(scale);
    addBox(res, p, '#a58a70', [0, 0.07, 0], [1.25, 0.14, 0.95]);
    addBox(res, p, color, [0, 0.44, 0], [1.11, 0.73, 0.8]);
    for (const side of [-1, 1] as const) {
      const roofP = addBox(res, p, roof, [side * 0.302, 0.89, 0.015], [0.72, 0.13, 1.02], 0.055);
      roofP.rotation.z = -side * 0.43;
    }
    addBox(res, p, '#427888', [-0.29, 0.5, 0.425], [0.26, 0.29, 0.045]);
    addBox(res, p, '#f9ecb0', [-0.29, 0.52, 0.454], [0.17, 0.16, 0.027]);
    addBox(res, p, '#507974', [0.2, 0.38, 0.429], [0.25, 0.42, 0.06]);
    addBox(res, p, '#f4edc7', [0.2, 0.14, 0.48], [0.37, 0.1, 0.21]);
  };

  const addTower = (x: number, z: number, h: number, color: string) => {
    const p = addGroup(staticScratch, x, 0.6, z, 0.05);
    addBox(res, p, color, [0, h / 2, 0], [0.49, h, 0.53], 0.07);
    addBox(res, p, '#bad5cb', [0, h + 0.07, 0], [0.45, 0.13, 0.46], 0.04);
    for (let j = 0; j < Math.floor(h / 0.3) - 1; j++) {
      for (const k of [-1, 1] as const) {
        addBox(res, p, '#bdded4', [k * 0.12, 0.35 + j * 0.27, 0.277], [0.116, 0.115, 0.033], 0.025);
      }
    }
  };

  addTower(-10.95, 4.55, 1.85, '#637f9a');
  addTower(-11.47, 4.57, 1.43, '#68989d');
  addTower(-10.85, 4.02, 1.05, '#ebae7f');
  addHouse(-8.25, -0.7, 0.72, '#eecc9b', '#d67241');
  addHouse(0.17, -0.03, 0.76, '#f2d9a0', '#629a92');
  addHouse(2.77, -1.28, 0.76, '#edcb83', '#487d8c');
  addHouse(-4.55, 5.25, 0.72, '#f1d99d', '#d57754');

  // 7. Landmark 2: Navy Harbor (海军码头)
  const addContainers = (x: number, z: number) => {
    const p = addGroup(staticScratch, x, 0.57, z, 0.08);
    for (const [dx, dy, dz, c] of [
      [0, 0, 0, '#dd7048'],
      [0, 0.37, 0.02, '#f7bf56'],
      [0.02, 0, 0.45, '#40959c'],
      [0.25, 0, 0.91, '#5472a7'],
    ] as const) {
      addBox(res, p, c, [dx, dy + 0.18, dz], [0.97, 0.34, 0.36], 0.027);
      for (let k = -3; k <= 3; k++) {
        addBox(res, p, '#d5b783', [dx + k * 0.115, dy + 0.18, dz + 0.187], [0.021, 0.255, 0.023], 0.01);
      }
    }
  };
  addContainers(-4.24, 2.55);
  addContainers(-3.97, 4.4);

  const jetty = addGroup(staticScratch, -2.87, 0.385, 3.31, -0.47);
  addBox(res, jetty, '#725f5a', [0.67, -0.09, 0], [2.15, 0.18, 1.02], 0.09);
  for (let i = 0; i < 11; i++) {
    addBox(res, jetty, i % 2 ? '#b98557' : '#d5aa71', [-0.31 + i * 0.191, 0.014, 0], [0.18, 0.115, 0.98], 0.022);
  }
  for (const x of [-0.32, 0.46, 1.28, 1.63]) {
    for (const z of [-0.43, 0.43]) {
      addCyl(res, jetty, '#715348', [x, -0.19, z], 0.09, 0.73, 0.105, 12);
      addCyl(res, jetty, '#f0d2a0', [x, 0.201, z], 0.074, 0.055, 0.079, 12);
    }
  }
  addPlank(res, [-3.58, 3.28], [-2.99, 3.31], 0.53, 0.68, '#c6a16e', staticScratch, 0.125);

  const quayBoard = addGroup(staticScratch, -2.75, 0.39, 3.49, 0.15);
  for (const x of [-0.223, 0.223]) {
    addCyl(res, quayBoard, '#77584b', [x, 0.33, 0], 0.035, 0.66, 0.045, 10);
  }
  addBox(res, quayBoard, '#254f6b', [0, 0.68, 0], [0.63, 0.23, 0.067], 0.046);
  addMesh(
    res,
    new THREE.PlaneGeometry(0.46, 0.19),
    res.labelMaterial('⚓', '#fff0be'),
    quayBoard,
    [0, 0.683, 0.036],
    false,
    false,
  );

  // Floating buoys (kept in small animated groups for gentle sea bobbing)
  const buoyGroups: THREE.Group[] = [];
  for (const [x, z] of [
    [-1.96, 4.18],
    [-1.34, 3.35],
    [-1.47, 1.55],
  ] as const) {
    addFlatCircle(res, staticScratch, res.clearMat('#e6efd1', 0.58), [x, -0.206, z], 0.16, 0.135);
    const b = addGroup(root, x, 0, z);
    addCyl(res, b, '#df6a4b', [0, -0.131, 0], 0.089, 0.14, 0.11, 14);
    addCyl(res, b, '#ffdd91', [0, -0.047, 0], 0.072, 0.07, 0.092, 14);
    buoyGroups.push(b);
  }

  const crane = addGroup(staticScratch, -4.37, 0.61, 4.33, -0.24);
  addBox(res, crane, '#766855', [0, 0.09, 0], [0.48, 0.18, 0.36]);
  addBox(res, crane, '#f03845', [0, 0.75, 0], [0.12, 1.45, 0.14], 0.02);
  const boom = addBox(res, crane, '#ea6951', [0.48, 1.38, -0.02], [1.14, 0.12, 0.13], 0.02);
  boom.rotation.z = -0.17;
  addStroke(
    res,
    crane,
    [
      [0.92, 1.37, 0],
      [0.92, 0.91, 0],
    ],
    '#574a4a',
    0.016,
    false,
  );
  addBox(res, crane, '#f7bb46', [0.92, 0.79, 0], [0.25, 0.22, 0.25]);

  // 8. Goal Landmark: Penguin Island Lighthouse & Bridge Flag
  const lh = addGroup(staticScratch, 10.8, 0.57, -5.34);
  addCyl(res, lh, '#8ca9a4', [0, 0.1, 0], 0.61, 0.2, 0.66, 12);
  const lhRings = ['#f4e8c9', '#dc6058', '#f4e8c9', '#dc6058', '#f4e8c9'];
  for (let i = 0; i < 5; i++) {
    addCyl(res, lh, lhRings[i], [0, 0.27 + 0.3 * i, 0], 0.34 - i * 0.026, 0.304, 0.366 - i * 0.026, 24);
  }
  addCyl(res, lh, '#5d7186', [0, 1.7, 0], 0.36, 0.12, 0.36, 24);
  const beaconMat = res.emissiveMat('#fbd77e', '#ffc84a', 0.35, 0.35);
  const lighthouseBeacon = addCyl(res, root, beaconMat, [10.8, 0.57 + 1.87, -5.34], 0.219, 0.27, 0.22, 20, false);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    addCyl(res, lh, '#774e54', [Math.sin(a) * 0.23, 1.87, Math.cos(a) * 0.23], 0.027, 0.31, 0.027, 8);
  }
  addCyl(res, lh, '#d35048', [0, 2.13, 0], 0.026, 0.35, 0.43, 20);
  addBall(res, lh, '#ffd06c', [0, 2.34, 0], [0.065, 0.071, 0.065]);

  // Bridge Flag (pole static, pennant gently waves)
  addCyl(res, staticScratch, '#f0c885', [-0.71, 0.19 + 1.1, 0.66], 0.052, 2.26, 0.056, 12);
  const flagClothPivot = addGroup(root, -0.71, 0.19 + 2.11, 0.66);
  const flagBody = addBox(res, flagClothPivot, '#ec6245', [0.36, 0, 0], [0.73, 0.37, 0.075], 0.035);
  flagBody.rotation.z = -0.06;
  const flagAccent = addBox(res, flagClothPivot, '#ffe8ad', [0.35, 0, 0.046], [0.16, 0.16, 0.023], 0.04);
  flagAccent.rotation.z = 0.72;

  // 9. Landmark 3: Airfield (空军机场)
  const runway = addGroup(staticScratch, RUNWAY_POSE.x, RUNWAY_POSE.y, RUNWAY_POSE.z, RUNWAY_POSE.angle);
  addBox(res, runway, '#998f6f', [0, 0.009, 0], [3.45, 0.12, 1.05], 0.067);
  addBox(res, runway, '#4c6470', [0, 0.09, 0], [3.28, 0.102, 0.88], 0.055);
  for (let x = -1.41; x < 1.45; x += 0.34) {
    addBox(res, runway, '#ede6c2', [x, 0.15, 0], [0.19, 0.016, 0.055], 0.008, false);
  }
  for (const end of [-1, 1] as const) {
    for (const z of [-0.3, -0.204, 0.204, 0.3]) {
      addBox(res, runway, '#ede6c2', [end * 1.385, 0.151, z], [0.26, 0.018, 0.039], 0.006, false);
    }
  }
  for (const x of [-1.34, -0.7, 0.08, 0.78, 1.39]) {
    for (const z of [-0.465, 0.465]) {
      addCyl(res, runway, z > 0 ? '#f9ce6e' : '#97cfe0', [x, 0.15, z], 0.033, 0.08, 0.037, 10, false);
    }
  }
  // Windsock pole static, sock animated
  addCyl(res, runway, '#edecc4', [1.62, 0.61, 0.45], 0.037, 1.12, 0.043, 10);

  runway.updateMatrixWorld(true);
  const runwayTransform = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
  };
  runway.getWorldPosition(runwayTransform.position);
  runway.getWorldQuaternion(runwayTransform.quaternion);

  // Place animated windsock at exact world position of pole tip
  const sockAnchorLocal = new THREE.Vector3(1.62, 1.1, 0.45);
  const sockAnchorWorld = sockAnchorLocal.applyMatrix4(runway.matrixWorld);
  const windsockPivot = addGroup(root, sockAnchorWorld.x, sockAnchorWorld.y, sockAnchorWorld.z, RUNWAY_POSE.angle);
  const sock = addMesh(
    res,
    new THREE.CylinderGeometry(0.13, 0.054, 0.36, 14),
    '#e77346',
    windsockPivot,
    [0.17, 0, 0],
  );
  sock.rotation.z = Math.PI / 2;
  const sockRing = addCyl(res, windsockPivot, '#f7ebc9', [0.14, 0, 0], 0.109, 0.081, 0.112, 14);
  sockRing.rotation.z = Math.PI / 2;

  // Arched blue hangar
  const hangar = addGroup(staticScratch, 4.74, 0.61, 0.36, 0.275);
  addBox(res, hangar, '#a8b6b5', [0, 0.07, 0], [1.13, 0.14, 0.86], 0.041);
  addBox(res, hangar, '#d7dfc6', [0, 0.36, 0], [1.03, 0.57, 0.82]);
  const hangarRoof = addMesh(
    res,
    new THREE.CylinderGeometry(0.54, 0.54, 0.88, 22, 1, false, 0, Math.PI),
    '#638bba',
    hangar,
    [0, 0.62, 0],
  );
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.y = Math.PI / 2;
  addBox(res, hangar, '#425664', [0, 0.324, 0.423], [0.74, 0.43, 0.039], 0.037);
  for (let z = 0; z < 4; z++) {
    addBox(res, hangar, '#819c9e', [0, 0.16 + 0.094 * z, 0.449], [0.67, 0.068, 0.039], 0.016);
  }
  addBox(res, hangar, '#ffe3a4', [0, 0.575, 0.451], [0.62, 0.055, 0.029], 0.016);

  // Bake all static geometry into merged material buckets for fast rendering on Mac/Mobile
  bakeStaticGroup(res, staticScratch, root);

  return {
    root,
    edgeVisuals,
    tileVisuals,
    activeEdgeBaseMat,
    activeEdgeRunnerMat,
    activeEdgeArrowMat,
    ferryLaneMeshes,
    ferryLaneDefaultMat,
    ferryLaneActiveMat,
    ferryLaneDimMat,
    airLaneMeshes,
    airLaneDefaultMat,
    airLaneActiveMat,
    airLaneDimMat,
    rippleDriftGroup,
    windsockPivot,
    flagClothPivot,
    lighthouseBeacon,
    buoyGroups,
    runwayTransform,
  };
}

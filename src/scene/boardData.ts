import type { NodeId } from '../game/contracts';

export type Point2 = readonly [number, number];
export type Point3 = readonly [number, number, number];

export const BASE_Y = 0.655;
export const TILE_TOP_Y = 0.96;

export const PALETTE = {
  sky: '#67c5d5',
  fog: '#94dce1',
  sea: '#2c9eb9',
  aqua: '#58c9cb',
  shoal: '#86d6c9',
  deep: '#217b8a',
  top: '#93c871',
  eastTop: '#9fcb76',
  goalTop: '#a4d6bf',
  goalSnow: '#d5e9cc',
  sand: '#f2c98f',
  stone: '#d59869',
  dark: '#243347',
  cream: '#fff0c7',
  yellow: '#ffc95c',
  orange: '#e96a3f',
  coral: '#e84f46',
  road: '#5e6155',
  wood: '#875743',
  blue: '#4167a1',
  green: '#4f9b61',
  snow: '#e8f3df',
  ice: '#9ecacc',
} as const;

export const NODES: Readonly<Record<NodeId, Point2>> = {
  S: [-10.15, 5],
  A: [-8.55, 3.35],
  L1: [-9.7, 1.9],
  L2: [-9.7, -0.05],
  L3: [-8.35, -1.74],
  L4: [-6.23, -2.2],
  L5: [-4.2, -1.63],
  H1: [-6.7, 3.9],
  H2: [-5.1, 3.68],
  P: [-3.65, 3.25],
  J: [0.4, 1.1],
  C1: [1.17, -0.54],
  C2: [1.96, -2.03],
  C3: [3.58, -2.45],
  X: [3.43, 1.28],
  Z: [5.13, -2.18],
  E1: [6.03, -2.7],
  E2: [6.98, -3.2],
  E3: [7.99, -3.72],
  E4: [8.85, -4.33],
  I: [10.01, -4.87],
};

export const ROAD_PATHS: readonly (readonly NodeId[])[] = [
  ['S', 'A', 'L1', 'L2', 'L3', 'L4', 'L5', 'J', 'C1', 'C2', 'C3', 'Z', 'E1', 'E2', 'E3', 'E4', 'I'],
  ['A', 'H1', 'H2', 'P'],
  ['P', 'L4'],
  ['J', 'X', 'C2'],
];

export const SPECIAL_TILES: Partial<Readonly<Record<NodeId, string>>> = {
  L1: '≈',
  L2: '!',
  L3: '≈',
  C2: '?',
  H2: '!',
  P: '⚓',
  X: '✈',
  S: '⇧',
  I: '★',
};

export const WEST_ISLAND: readonly Point2[] = [
  [-11.7, 6.9], [-12.3, 3], [-12.6, -0.4], [-11.25, -3.6], [-8.8, -5],
  [-6.65, -4.55], [-5.15, -3.42], [-2.25, -3.45], [-0.95, -2.02], [-1.65, -0.04],
  [-3.07, 1.6], [-2.34, 3.15], [-2.65, 5.8], [-5.8, 6.35], [-8.1, 7.36],
];

export const EAST_ISLAND: readonly Point2[] = [
  [-1.04, 1.25], [-0.36, -0.6], [0.14, -2.6], [2.9, -3.75], [5.3, -3.5],
  [6.22, -2.31], [6.18, 0.35], [5.3, 2.7], [2.82, 3.58], [0.65, 3.08], [-0.66, 2.65],
];

export const GOAL_ISLAND: readonly Point2[] = [
  [7.8, -4.03], [8.12, -6.3], [9.68, -7.25], [12.05, -6.69],
  [12.72, -5.06], [11.12, -3.49], [9.32, -3.1],
];

export const MARSH_POLY: readonly Point2[] = [
  [-11.47, 1.92], [-11.34, 0.42], [-11.28, -0.84], [-10.49, -2.33], [-9.45, -2.63],
  [-8.38, -2.31], [-7.52, -1.42], [-7.93, -0.63], [-8.84, -0.01], [-8.96, 1.06], [-9.94, 1.99],
];

export const FERRY_LANE_POINTS: readonly Point3[] = [
  [-3.35, -0.09, 3.05],
  [-2.4, -0.09, 2.91],
  [-1.6, -0.09, 1.97],
  [-0.2, -0.09, 1.2],
];

export const AIR_LANE_POINTS: readonly Point3[] = [
  [3.55, 0.88, 1.31],
  [5.49, 1.16, 0.98],
  [5.98, 1.37, -0.48],
  [5.18, 0.9, -2.06],
];

export const RUNWAY_POSE = {
  x: 3.82,
  y: 0.605,
  z: 2.17,
  angle: 0.31,
} as const;

export const FERRY_POSES = {
  docked: { x: -1.75, y: -0.02, z: 2.54, angle: 1.13 },
  moored: { x: -1.12, y: -0.02, z: 4.22, angle: 0.48 },
  departed: { x: -0.58, y: -0.02, z: 5.95, angle: 2.52 },
  eastDrop: { x: -1.32, y: -0.02, z: 1.48, angle: 0.92 },
} as const;

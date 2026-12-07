import type { MoveId, NodeId, Preset, PresetId, Travel } from './contracts';

export const MAX_ROUNDS = 6;
export const INITIAL_SUPPLIES = 3;
export const FERRY_COST = 1;
export const AIR_COST = 3;

export const PRESETS: readonly Preset[] = Object.freeze([
  Object.freeze({ id: 'morning', name: '早潮', ferryRound: 2 }),
  Object.freeze({ id: 'evening', name: '晚潮', ferryRound: 3 }),
  Object.freeze({ id: 'fog', name: '雾港', ferryRound: 4 }),
]);

const PRESET_MAP: Readonly<Record<PresetId, Preset>> = Object.freeze({
  morning: PRESETS[0],
  evening: PRESETS[1],
  fog: PRESETS[2],
});

export function isPresetId(value: unknown): value is PresetId {
  return value === 'morning' || value === 'evening' || value === 'fog';
}

export function getPreset(preset: PresetId): Preset {
  const found = PRESET_MAP[preset];
  if (!found) {
    throw new RangeError(`Unknown preset: ${String(preset)}`);
  }
  return found;
}

export const NAMES: Readonly<Record<NodeId, string>> = Object.freeze({
  S: '滨海出发点',
  A: '分岔口',
  L1: '陆军沼泽 · 一段',
  L2: '滨海补给站',
  L3: '陆军沼泽 · 二段',
  L4: '栈道北口',
  L5: '前海前站',
  H1: '临海引道',
  H2: '港区检查站',
  P: '海军码头',
  J: '前海中转站',
  C1: '环岛公路',
  C2: '岛前补给站',
  C3: '桥头坡道',
  X: '空军机场',
  Z: '跨海桥头',
  E1: '跨海大桥 · 一段',
  E2: '跨海大桥 · 二段',
  E3: '跨海大桥 · 三段',
  E4: '跨海大桥 · 四段',
  I: '企鹅岛',
});

export const NODE_IDS: readonly NodeId[] = Object.freeze(
  Object.keys(NAMES) as NodeId[],
);

export function isNodeId(value: unknown): value is NodeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(NAMES, value);
}

export interface BoardEdge {
  readonly id: MoveId;
  readonly to: NodeId;
  readonly kind: Travel;
  readonly label: string;
  readonly cost: number;
}

function walkEdge(to: NodeId, label?: string): BoardEdge {
  return Object.freeze({
    id: `go:${to}` as MoveId,
    to,
    kind: 'walk',
    label: label ?? `前往${NAMES[to]}`,
    cost: 0,
  });
}

export const BOARD_EDGES: Readonly<Record<NodeId, readonly BoardEdge[]>> = Object.freeze({
  S: Object.freeze([walkEdge('A')]),
  A: Object.freeze([
    walkEdge('L1', '陆军 · 沼泽路'),
    walkEdge('H1', '海军 · 码头'),
  ]),
  L1: Object.freeze([walkEdge('L2')]),
  L2: Object.freeze([walkEdge('L3')]),
  L3: Object.freeze([walkEdge('L4')]),
  L4: Object.freeze([walkEdge('L5')]),
  L5: Object.freeze([walkEdge('J')]),
  H1: Object.freeze([walkEdge('H2')]),
  H2: Object.freeze([walkEdge('P')]),
  P: Object.freeze([
    Object.freeze({
      id: 'ferry',
      to: 'J',
      kind: 'ferry',
      label: '搭乘渡轮',
      cost: FERRY_COST,
    }),
    walkEdge('L4', '沿陆路绕行'),
  ]),
  J: Object.freeze([
    walkEdge('C1', '登岛公路'),
    walkEdge('X', '前往空军机场'),
  ]),
  C1: Object.freeze([walkEdge('C2')]),
  C2: Object.freeze([walkEdge('C3')]),
  C3: Object.freeze([walkEdge('Z')]),
  X: Object.freeze([
    Object.freeze({
      id: 'air',
      to: 'Z',
      kind: 'air',
      label: '召唤空运',
      cost: AIR_COST,
    }),
    walkEdge('C2', '步行前往岛前补给站'),
  ]),
  Z: Object.freeze([walkEdge('E1')]),
  E1: Object.freeze([walkEdge('E2')]),
  E2: Object.freeze([walkEdge('E3')]),
  E3: Object.freeze([walkEdge('E4')]),
  E4: Object.freeze([walkEdge('I')]),
  I: Object.freeze([]),
});

export function findEdgeByTarget(from: NodeId, to: NodeId): BoardEdge | undefined {
  return BOARD_EDGES[from].find((edge) => edge.to === to);
}

export type EventPoolId = 'marsh' | 'l2' | 'h2' | 'c2';

export const NODE_EVENT_POOL: Readonly<Partial<Record<NodeId, EventPoolId>>> = Object.freeze({
  L1: 'marsh',
  L3: 'marsh',
  L2: 'l2',
  H2: 'h2',
  C2: 'c2',
});

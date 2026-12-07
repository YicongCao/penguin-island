import type {
  Choice,
  DispatchResult,
  GameAction,
  GameLog,
  GameState,
  LandingEvent,
  PresetId,
  Ruleset,
} from './contracts';
import {
  BOARD_EDGES,
  INITIAL_SUPPLIES,
  MAX_ROUNDS,
  NAMES,
  findEdgeByTarget,
  getPreset,
  isNodeId,
  isPresetId,
} from './board';
import { drawLandingEvent, isOfficeEvent } from './events';
import { normalizeSeed, rollDieForRound } from './rng';

const CLASSIC_SAVE_KEYS = [
  'preset',
  'seed',
  'phase',
  'round',
  'position',
  'rolled',
  'remaining',
  'supplies',
  'hasAir',
  'boarded',
  'pending',
  'penalty',
  'route',
  'log',
  'version',
] as const;
const STATE_KEYS = [...CLASSIC_SAVE_KEYS, 'ruleset'] as const;

const EVENT_KEYS = [
  'id',
  'title',
  'text',
  'effectLabel',
  'art',
  'supplyDelta',
  'nextPenalty',
] as const;

const LOG_KEYS = ['round', 'text', 'kind'] as const;

const MAX_REPLAY_VERSION = 64;

export function createGame(preset: PresetId, seed: number, ruleset: Ruleset = 'office'): GameState {
  getPreset(preset);
  return {
    preset,
    seed: normalizeSeed(seed),
    phase: 'roll',
    round: 1,
    position: 'S',
    rolled: 0,
    remaining: 0,
    supplies: INITIAL_SUPPLIES,
    hasAir: true,
    boarded: false,
    pending: null,
    penalty: 0,
    route: ['S'],
    log: [],
    version: 0,
    ruleset,
  };
}

export function choices(state: GameState): readonly Choice[] {
  if (
    state.phase !== 'move' ||
    state.remaining <= 0 ||
    state.pending !== null ||
    state.position === 'I' ||
    !isPresetId(state.preset) ||
    !isNodeId(state.position)
  ) {
    return [];
  }

  const { ferryRound } = getPreset(state.preset);
  const edges = BOARD_EDGES[state.position];

  return edges.map((edge): Choice => {
    if (edge.kind === 'walk') {
      return {
        id: edge.id,
        to: edge.to,
        kind: 'walk',
        label: edge.label,
        cost: edge.cost,
        available: true,
      };
    }

    if (edge.kind === 'ferry') {
      if (state.boarded) {
        return {
          id: edge.id,
          to: edge.to,
          kind: 'ferry',
          label: edge.label,
          cost: edge.cost,
          available: false,
          reason: '本局渡轮已搭乘',
        };
      }
      if (state.round < ferryRound) {
        return {
          id: edge.id,
          to: edge.to,
          kind: 'ferry',
          label: edge.label,
          cost: edge.cost,
          available: false,
          reason: `第 ${ferryRound} 轮靠港，尚未发船`,
        };
      }
      if (state.round > ferryRound) {
        return {
          id: edge.id,
          to: edge.to,
          kind: 'ferry',
          label: edge.label,
          cost: edge.cost,
          available: false,
          reason: `第 ${ferryRound} 轮渡轮已离港`,
        };
      }
      if (state.supplies < edge.cost) {
        return {
          id: edge.id,
          to: edge.to,
          kind: 'ferry',
          label: edge.label,
          cost: edge.cost,
          available: false,
          reason: `物资不足（需 ${edge.cost} 箱）`,
        };
      }
      return {
        id: edge.id,
        to: edge.to,
        kind: 'ferry',
        label: edge.label,
        cost: edge.cost,
        available: true,
      };
    }

    if (!state.hasAir) {
      return {
        id: edge.id,
        to: edge.to,
        kind: 'air',
        label: edge.label,
        cost: edge.cost,
        available: false,
        reason: '唯一空军支援已使用',
      };
    }
    if (state.supplies < edge.cost) {
      return {
        id: edge.id,
        to: edge.to,
        kind: 'air',
        label: edge.label,
        cost: edge.cost,
        available: false,
        reason: `物资不足（需 ${edge.cost} 箱）`,
      };
    }
    return {
      id: edge.id,
      to: edge.to,
      kind: 'air',
      label: edge.label,
      cost: edge.cost,
      available: true,
    };
  });
}

function clonePending(pending: LandingEvent | null): LandingEvent | null {
  return pending ? { ...pending } : null;
}

function cloneLog(log: readonly GameLog[]): GameLog[] {
  return log.map((entry) => ({ ...entry }));
}

export function dispatch(
  state: GameState,
  action: GameAction,
  expectedVersion?: number,
): DispatchResult | null {
  if (expectedVersion !== undefined) {
    if (
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 0 ||
      state.version !== expectedVersion
    ) {
      return null;
    }
  }

  if (
    !isPresetId(state.preset) ||
    !isNodeId(state.position) ||
    !Number.isInteger(state.round) ||
    state.round < 1 ||
    state.round > MAX_ROUNDS ||
    !Number.isInteger(state.version) ||
    state.version < 0 ||
    state.phase === 'won' ||
    state.phase === 'lost'
  ) {
    return null;
  }

  if (action === 'roll') {
    if (
      state.phase !== 'roll' ||
      state.pending !== null ||
      state.remaining !== 0 ||
      state.position === 'I'
    ) {
      return null;
    }

    const rolled = rollDieForRound(state.seed, state.round);
    const appliedPenalty = Math.max(0, state.penalty);
    const remaining = Math.max(1, rolled - appliedPenalty);

    let text: string;
    if (appliedPenalty === 0) {
      text = `第 ${state.round} 轮掷出 ${rolled} 点`;
    } else if (remaining < rolled) {
      text = `第 ${state.round} 轮掷出 ${rolled} 点，受沼泽拖累 -${rolled - remaining}，可走 ${remaining} 步`;
    } else {
      text = `第 ${state.round} 轮掷出 ${rolled} 点，受沼泽拖累但保底可走 1 步`;
    }

    const nextState: GameState = {
      ...state,
      phase: 'move',
      rolled,
      remaining,
      penalty: 0,
      pending: null,
      route: [...state.route],
      log: [...cloneLog(state.log), { round: state.round, kind: 'roll', text }],
      version: state.version + 1,
    };

    return { state: nextState, rolled };
  }

  if (action === 'ack') {
    if (
      state.phase !== 'event' ||
      state.pending === null ||
      state.remaining !== 0
    ) {
      return null;
    }

    if (state.round >= MAX_ROUNDS) {
      const lostState: GameState = {
        ...state,
        phase: 'lost',
        pending: null,
        route: [...state.route],
        log: cloneLog(state.log),
        version: state.version + 1,
      };
      return { state: lostState };
    }

    const nextRoundState: GameState = {
      ...state,
      phase: 'roll',
      round: state.round + 1,
      rolled: 0,
      remaining: 0,
      pending: null,
      route: [...state.route],
      log: cloneLog(state.log),
      version: state.version + 1,
    };
    return { state: nextRoundState };
  }

  if (
    state.phase !== 'move' ||
    state.remaining < 1 ||
    state.pending !== null ||
    state.position === 'I'
  ) {
    return null;
  }

  const availableChoices = choices(state);
  const chosen = availableChoices.find((choice) => choice.id === action);
  if (!chosen || !chosen.available) {
    return null;
  }

  const from = state.position;
  const to = chosen.to;
  const newRemaining = state.remaining - 1;
  const afterTravelSupplies = state.supplies - chosen.cost;
  const hasAir = chosen.kind === 'air' ? false : state.hasAir;
  const boarded = chosen.kind === 'ferry' ? true : state.boarded;
  const newRoute = [...state.route, to];

  let travelText: string;
  if (chosen.kind === 'ferry') {
    travelText = `搭乘渡轮抵达${NAMES[to]}（消耗 ${chosen.cost} 箱物资）`;
  } else if (chosen.kind === 'air') {
    travelText = `动用空军支援飞抵${NAMES[to]}（消耗 ${chosen.cost} 箱物资）`;
  } else if (to === 'I') {
    travelText = `抵达${NAMES[to]}，远征成功！`;
  } else {
    travelText = `前往${NAMES[to]}`;
  }

  const nextLog = [
    ...cloneLog(state.log),
    { round: state.round, kind: chosen.kind, text: travelText },
  ];
  const travel = { kind: chosen.kind, from, to };

  // Priority 1: Entering I immediately wins, even with remaining movement or on round 6.
  if (to === 'I') {
    const wonState: GameState = {
      ...state,
      phase: 'won',
      position: to,
      remaining: newRemaining,
      supplies: afterTravelSupplies,
      hasAir,
      boarded,
      pending: null,
      route: newRoute,
      log: nextLog,
      version: state.version + 1,
    };
    return { state: wonState, travel };
  }

  // Priority 2: Movement still remaining — passing through never draws a landing event.
  if (newRemaining > 0) {
    const movingState: GameState = {
      ...state,
      phase: 'move',
      position: to,
      remaining: newRemaining,
      supplies: afterTravelSupplies,
      hasAir,
      boarded,
      pending: null,
      route: newRoute,
      log: nextLog,
      version: state.version + 1,
    };
    return { state: movingState, travel };
  }

  // Priority 3: Stopped (remaining === 0) — draw and atomically settle landing event if present.
  const event = drawLandingEvent(to, state);

  if (event !== null) {
    const settledSupplies = Math.max(0, afterTravelSupplies + event.supplyDelta);
    const settledPenalty = state.penalty + event.nextPenalty;
    const eventLog: GameLog = {
      round: state.round,
      kind: isOfficeEvent(event) ? 'office' : 'event',
      text: `${NAMES[to]}事件「${event.title}」：${event.effectLabel}`,
    };

    const eventState: GameState = {
      ...state,
      phase: 'event',
      position: to,
      remaining: 0,
      supplies: settledSupplies,
      hasAir,
      boarded,
      pending: clonePending(event),
      penalty: settledPenalty,
      route: newRoute,
      log: [...nextLog, eventLog],
      version: state.version + 1,
    };
    return { state: eventState, travel };
  }

  // No landing event on this stop: round ends (or game loses on round 6).
  if (state.round >= MAX_ROUNDS) {
    const lostState: GameState = {
      ...state,
      phase: 'lost',
      position: to,
      remaining: 0,
      supplies: afterTravelSupplies,
      hasAir,
      boarded,
      pending: null,
      route: newRoute,
      log: nextLog,
      version: state.version + 1,
    };
    return { state: lostState, travel };
  }

  const nextRoundState: GameState = {
    ...state,
    phase: 'roll',
    round: state.round + 1,
    position: to,
    rolled: 0,
    remaining: 0,
    supplies: afterTravelSupplies,
    hasAir,
    boarded,
    pending: null,
    route: newRoute,
    log: nextLog,
    version: state.version + 1,
  };
  return { state: nextRoundState, travel };
}

export function serialize(state: GameState): string {
  const snapshot: Omit<GameState, 'ruleset'> = {
    preset: state.preset,
    seed: state.seed,
    phase: state.phase,
    round: state.round,
    position: state.position,
    rolled: state.rolled,
    remaining: state.remaining,
    supplies: state.supplies,
    hasAir: state.hasAir,
    boarded: state.boarded,
    pending: clonePending(state.pending),
    penalty: state.penalty,
    route: [...state.route],
    log: cloneLog(state.log),
    version: state.version,
  };
  // Preserve the released save format while a classic voyage is still in progress.
  return JSON.stringify(state.ruleset === 'classic' ? snapshot : { ...snapshot, ruleset: state.ruleset });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(obj: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== expectedKeys.length) {
    return false;
  }
  return expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(obj, key));
}

function eventsEqual(a: LandingEvent | null, b: unknown): boolean {
  if (a === null) {
    return b === null;
  }
  if (!isPlainRecord(b) || !hasExactKeys(b, EVENT_KEYS)) {
    return false;
  }
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.text === b.text &&
    a.effectLabel === b.effectLabel &&
    a.art === b.art &&
    a.supplyDelta === b.supplyDelta &&
    a.nextPenalty === b.nextPenalty
  );
}

function logsEqual(a: readonly GameLog[], b: unknown): boolean {
  if (!Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const item = b[i];
    if (!isPlainRecord(item) || !hasExactKeys(item, LOG_KEYS)) {
      return false;
    }
    if (
      a[i].round !== item.round ||
      a[i].kind !== item.kind ||
      a[i].text !== item.text
    ) {
      return false;
    }
  }
  return true;
}

function statesEqual(replayed: GameState, candidate: Record<string, unknown>): boolean {
  if (
    replayed.preset !== candidate.preset ||
    replayed.seed !== candidate.seed ||
    replayed.phase !== candidate.phase ||
    replayed.round !== candidate.round ||
    replayed.position !== candidate.position ||
    replayed.rolled !== candidate.rolled ||
    replayed.remaining !== candidate.remaining ||
    replayed.supplies !== candidate.supplies ||
    replayed.hasAir !== candidate.hasAir ||
    replayed.boarded !== candidate.boarded ||
    replayed.penalty !== candidate.penalty ||
    replayed.version !== candidate.version
  ) {
    return false;
  }
  if (!Array.isArray(candidate.route) || replayed.route.length !== candidate.route.length) {
    return false;
  }
  for (let i = 0; i < replayed.route.length; i += 1) {
    if (replayed.route[i] !== candidate.route[i]) {
      return false;
    }
  }
  return eventsEqual(replayed.pending, candidate.pending) && logsEqual(replayed.log, candidate.log);
}

export function restore(raw: string): GameState | null {
  if (typeof raw !== 'string' || raw.length === 0) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isPlainRecord(parsed)) return null;
  let ruleset: Ruleset;
  if (hasExactKeys(parsed, CLASSIC_SAVE_KEYS)) {
    ruleset = 'classic';
  } else if (hasExactKeys(parsed, STATE_KEYS) && parsed.ruleset === 'office') {
    ruleset = parsed.ruleset;
  } else {
    return null;
  }

  if (!isPresetId(parsed.preset)) {
    return null;
  }

  if (
    typeof parsed.seed !== 'number' ||
    !Number.isInteger(parsed.seed) ||
    parsed.seed < 0 ||
    parsed.seed > 0xffffffff
  ) {
    return null;
  }

  if (
    typeof parsed.version !== 'number' ||
    !Number.isInteger(parsed.version) ||
    parsed.version < 0 ||
    parsed.version > MAX_REPLAY_VERSION
  ) {
    return null;
  }

  if (
    !Array.isArray(parsed.route) ||
    parsed.route.length < 1 ||
    parsed.route[0] !== 'S' ||
    !parsed.route.every(isNodeId)
  ) {
    return null;
  }

  // Replay deterministically from initial state to verify every step, RNG roll, event, and cost.
  let sim = createGame(parsed.preset, parsed.seed, ruleset);
  let routeIndex = 1;

  while (sim.version < parsed.version) {
    let result: DispatchResult | null = null;
    if (sim.phase === 'roll') {
      result = dispatch(sim, 'roll', sim.version);
    } else if (sim.phase === 'event') {
      result = dispatch(sim, 'ack', sim.version);
    } else if (sim.phase === 'move') {
      if (routeIndex >= parsed.route.length) {
        return null;
      }
      const nextNode = parsed.route[routeIndex];
      const edge = findEdgeByTarget(sim.position, nextNode);
      if (!edge) {
        return null;
      }
      result = dispatch(sim, edge.id, sim.version);
      routeIndex += 1;
    } else {
      return null;
    }

    if (!result) {
      return null;
    }
    sim = result.state;
  }

  if (routeIndex !== parsed.route.length) {
    return null;
  }

  if (!statesEqual(sim, parsed)) {
    return null;
  }

  return sim;
}

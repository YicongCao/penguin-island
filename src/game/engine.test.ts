import { describe, expect, it } from 'vitest';
import {
  NAMES,
  PRESETS,
  choices,
  createGame,
  dispatch,
  restore,
  serialize,
  type Choice,
  type GameState,
  type MoveId,
  type NodeId,
  type PresetId,
  type Ruleset,
} from './index';
import { BOARD_EDGES, NODE_IDS } from './board';
import { EVENT_POOLS } from './events';
import { rollDieForRound } from './rng';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

interface PlaythroughSummary {
  state: GameState;
  rolls: number[];
  events: Array<{ round: number; position: NodeId; id: string; supplyDelta: number; nextPenalty: number }>;
  snapshots: string[];
  passedEventNodes: NodeId[];
  rolledOneWithPenalty: boolean;
  round6EventSeen: boolean;
}

const EVENT_NODE_SET = new Set<NodeId>(['L1', 'L2', 'L3', 'H2', 'C2']);

function playGame(
  preset: PresetId,
  seed: number,
  pickBranch: (state: GameState, available: readonly Choice[]) => MoveId,
  ruleset?: Ruleset,
): PlaythroughSummary {
  let state = createGame(preset, seed, ruleset);
  const rolls: number[] = [];
  const events: PlaythroughSummary['events'] = [];
  const snapshots: string[] = [serialize(state)];
  const passedEventNodes: NodeId[] = [];
  let rolledOneWithPenalty = false;
  let round6EventSeen = false;

  while (state.phase !== 'won' && state.phase !== 'lost') {
    deepFreeze(state);

    if (state.phase === 'roll') {
      const hadPenalty = state.penalty > 0;
      const res = dispatch(state, 'roll', state.version);
      expect(res).not.toBeNull();
      if (!res) break;
      expect(res.rolled).toBeGreaterThanOrEqual(1);
      expect(res.rolled).toBeLessThanOrEqual(6);
      if (hadPenalty && res.rolled === 1) {
        rolledOneWithPenalty = true;
        expect(res.state.remaining).toBe(1);
      }
      rolls.push(res.rolled!);
      state = res.state;
      snapshots.push(serialize(state));
      continue;
    }

    if (state.phase === 'event') {
      expect(state.pending).not.toBeNull();
      if (state.round === 6) {
        round6EventSeen = true;
      }
      const pending = state.pending!;
      events.push({
        round: state.round,
        position: state.position,
        id: pending.id,
        supplyDelta: pending.supplyDelta,
        nextPenalty: pending.nextPenalty,
      });

      // Verify restore during pending event never duplicates rewards or penalty.
      const beforeAckSupplies = state.supplies;
      const beforeAckPenalty = state.penalty;
      const restoredPending = restore(serialize(state));
      expect(restoredPending).toEqual(state);

      const res = dispatch(state, 'ack', state.version);
      expect(res).not.toBeNull();
      if (!res) break;
      expect(res.state.supplies).toBe(beforeAckSupplies);
      expect(res.state.penalty).toBe(beforeAckPenalty);
      expect(res.state.pending).toBeNull();

      // Duplicate ack with stale version or non-event phase must fail.
      expect(dispatch(state, 'ack', state.version + 1)).toBeNull();
      expect(dispatch(res.state, 'ack', res.state.version)).toBeNull();

      state = res.state;
      snapshots.push(serialize(state));
      continue;
    }

    const opts = choices(state);
    expect(opts.length).toBeGreaterThan(0);
    const moveId = opts.length === 1 ? opts[0].id : pickBranch(state, opts);
    const res = dispatch(state, moveId, state.version);
    expect(res).not.toBeNull();
    if (!res) break;
    expect(res.travel).toBeDefined();
    expect(res.travel?.from).toBe(state.position);
    expect(res.travel?.to).toBe(res.state.position);

    if (EVENT_NODE_SET.has(res.state.position) && res.state.remaining > 0) {
      passedEventNodes.push(res.state.position);
      expect(res.state.phase).toBe('move');
      expect(res.state.pending).toBeNull();
    }

    state = res.state;
    snapshots.push(serialize(state));
  }

  return {
    state,
    rolls,
    events,
    snapshots,
    passedEventNodes,
    rolledOneWithPenalty,
    round6EventSeen,
  };
}

function findSeed(predicate: (seed: number) => boolean, maxSeed = 5000): number {
  for (let seed = 1; seed <= maxSeed; seed += 1) {
    if (predicate(seed)) return seed;
  }
  throw new Error(`No matching seed found in 1..${maxSeed}`);
}

describe('board topology, presets, and labels', () => {
  it('defines the three chart presets with exact ferry rounds', () => {
    expect(PRESETS).toEqual([
      { id: 'morning', name: '早潮', ferryRound: 2 },
      { id: 'evening', name: '晚潮', ferryRound: 3 },
      { id: 'fog', name: '雾港', ferryRound: 4 },
    ]);
  });

  it('names all 21 nodes in Chinese including all three landmarks', () => {
    expect(NODE_IDS).toHaveLength(21);
    for (const id of NODE_IDS) {
      expect(NAMES[id].length).toBeGreaterThan(0);
    }
    expect(NAMES.L1).toContain('沼泽');
    expect(NAMES.L3).toContain('沼泽');
    expect(NAMES.P).toContain('码头');
    expect(NAMES.X).toContain('机场');
    expect(NAMES.I).toBe('企鹅岛');
  });

  it('preserves all four route segments and exact path lengths (16 / 14 / 14 / 12)', () => {
    function walkPath(path: NodeId[]): number {
      for (let i = 0; i < path.length - 1; i += 1) {
        const edges = BOARD_EDGES[path[i]];
        expect(edges.some((e) => e.to === path[i + 1])).toBe(true);
      }
      return path.length - 1;
    }

    const landOnly: NodeId[] = ['S', 'A', 'L1', 'L2', 'L3', 'L4', 'L5', 'J', 'C1', 'C2', 'C3', 'Z', 'E1', 'E2', 'E3', 'E4', 'I'];
    const ferryOnly: NodeId[] = ['S', 'A', 'H1', 'H2', 'P', 'J', 'C1', 'C2', 'C3', 'Z', 'E1', 'E2', 'E3', 'E4', 'I'];
    const airOnly: NodeId[] = ['S', 'A', 'L1', 'L2', 'L3', 'L4', 'L5', 'J', 'X', 'Z', 'E1', 'E2', 'E3', 'E4', 'I'];
    const ferryAndAir: NodeId[] = ['S', 'A', 'H1', 'H2', 'P', 'J', 'X', 'Z', 'E1', 'E2', 'E3', 'E4', 'I'];
    const missedFerryDetour: NodeId[] = ['S', 'A', 'H1', 'H2', 'P', 'L4', 'L5', 'J'];
    const walkFromAirport: NodeId[] = ['J', 'X', 'C2', 'C3', 'Z'];

    expect(walkPath(landOnly)).toBe(16);
    expect(walkPath(ferryOnly)).toBe(14);
    expect(walkPath(airOnly)).toBe(14);
    expect(walkPath(ferryAndAir)).toBe(12);
    expect(walkPath(missedFerryDetour)).toBe(7);
    expect(walkPath(walkFromAirport)).toBe(4);
    expect(BOARD_EDGES.I).toHaveLength(0);
  });

  it('exposes expected fork labels and Choice.cost values', () => {
    const atA: GameState = { ...createGame('morning', 1), phase: 'move', position: 'A', rolled: 3, remaining: 2 };
    expect(choices(atA)).toEqual([
      { id: 'go:L1', to: 'L1', kind: 'walk', label: '陆军 · 沼泽路', cost: 0, available: true },
      { id: 'go:H1', to: 'H1', kind: 'walk', label: '海军 · 码头', cost: 0, available: true },
    ]);

    const atJ: GameState = { ...createGame('morning', 1), phase: 'move', position: 'J', rolled: 3, remaining: 2 };
    expect(choices(atJ)).toEqual([
      { id: 'go:C1', to: 'C1', kind: 'walk', label: '登岛公路', cost: 0, available: true },
      { id: 'go:X', to: 'X', kind: 'walk', label: '前往空军机场', cost: 0, available: true },
    ]);

    const atP: GameState = { ...createGame('morning', 1), phase: 'move', round: 2, position: 'P', rolled: 3, remaining: 1 };
    const pChoices = choices(atP);
    expect(pChoices.find((c) => c.id === 'ferry')).toMatchObject({ cost: 1, available: true, to: 'J', kind: 'ferry' });
    expect(pChoices.find((c) => c.id === 'go:L4')).toMatchObject({ cost: 0, available: true, to: 'L4', kind: 'walk' });

    const atX: GameState = { ...createGame('morning', 1), phase: 'move', round: 3, position: 'X', rolled: 3, remaining: 1 };
    const xChoices = choices(atX);
    expect(xChoices.find((c) => c.id === 'air')).toMatchObject({ cost: 3, available: true, to: 'Z', kind: 'air' });
    expect(xChoices.find((c) => c.id === 'go:C2')).toMatchObject({ cost: 0, available: true, to: 'C2', kind: 'walk' });
  });

  it('has four distinct landing event pools', () => {
    const ids = new Set<string>();
    for (const pool of Object.values(EVENT_POOLS)) {
      expect(pool.length).toBeGreaterThanOrEqual(3);
      for (const card of pool) {
        expect(ids.has(card.id)).toBe(false);
        ids.add(card.id);
      }
    }
    expect(EVENT_POOLS.marsh.some((c) => c.nextPenalty === 1)).toBe(true);
    expect(EVENT_POOLS.marsh.some((c) => c.nextPenalty === 0)).toBe(true);
    expect(EVENT_POOLS.marsh.every((c) => c.supplyDelta === 0)).toBe(true);
  });
});

describe('seeded RNG independence and reproducibility', () => {
  it('rolls fair 1..6 D6 values and handles edge seeds (0, negative, float)', () => {
    const counts = new Map<number, number>();
    for (let seed = 0; seed < 300; seed += 1) {
      for (let round = 1; round <= 6; round += 1) {
        const v = rollDieForRound(seed, round);
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(6);
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    for (let face = 1; face <= 6; face += 1) {
      expect(counts.get(face) ?? 0).toBeGreaterThan(200);
    }

    expect(createGame('morning', 0).seed).toBe(0);
    expect(createGame('morning', -5).seed).toBe((-5) >>> 0);
    expect(createGame('morning', 42.9).seed).toBe(42);
    expect(createGame('morning', Number.NaN).seed).toBe(1);
  });

  it('keeps the dice sequence identical regardless of route choices and drawn events', () => {
    const seed = 77;
    const landRun = playGame('morning', seed, (s) => (s.position === 'A' ? 'go:L1' : 'go:C1'));
    const harborRun = playGame('morning', seed, (s, opts) => {
      if (s.position === 'A') return 'go:H1';
      if (s.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
      if (s.position === 'J') return 'go:X';
      return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
    });

    const commonRounds = Math.min(landRun.rolls.length, harborRun.rolls.length);
    expect(commonRounds).toBeGreaterThanOrEqual(4);
    expect(landRun.rolls.slice(0, commonRounds)).toEqual(harborRun.rolls.slice(0, commonRounds));
  });

  it('reproduces identical dice and landing cards on same-seed retry', () => {
    const seed = 104;
    const strategy = (s: GameState, opts: readonly Choice[]): MoveId => {
      if (s.position === 'A') return 'go:L1';
      if (s.position === 'J') return 'go:X';
      return opts.find((c) => c.id === 'air' && c.available)?.id ?? opts.find((c) => c.available)!.id;
    };
    const first = playGame('evening', seed, strategy);
    const second = playGame('evening', seed, strategy);

    expect(second.rolls).toEqual(first.rolls);
    expect(second.events).toEqual(first.events);
    expect(second.state).toEqual(first.state);
  });
});

describe('real playthroughs: wins, losses, ferry/air/marsh, and replayable saves', () => {
  it('wins on morning chart using the round-2 ferry and prioritizes winning upon entering I', () => {
    const seed = findSeed((s) => {
      const run = playGame('morning', s, (st, opts) => {
        if (st.position === 'A') return 'go:H1';
        if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
        if (st.position === 'J') return 'go:C1';
        return opts.find((c) => c.available)!.id;
      });
      return run.state.phase === 'won' && run.state.boarded && run.state.remaining > 0;
    });

    const run = playGame('morning', seed, (st, opts) => {
      if (st.position === 'A') return 'go:H1';
      if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
      if (st.position === 'J') return 'go:C1';
      return opts.find((c) => c.available)!.id;
    });

    expect(run.state.phase).toBe('won');
    expect(run.state.position).toBe('I');
    expect(run.state.boarded).toBe(true);
    expect(run.state.remaining).toBeGreaterThan(0);
    expect(run.state.route).toContain('P');
    expect(run.state.route).toContain('J');
    expect(choices(run.state)).toEqual([]);
    expect(dispatch(run.state, 'roll')).toBeNull();
    expect(dispatch(run.state, 'ack')).toBeNull();

    for (const snap of run.snapshots) {
      expect(restore(snap)).not.toBeNull();
    }
  });

  it('wins using BOTH ferry and one-time airlift when harbor event grants +1 supply', () => {
    const seed = findSeed((s) => {
      const run = playGame('morning', s, (st, opts) => {
        if (st.position === 'A') return 'go:H1';
        if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
        if (st.position === 'J') return 'go:X';
        if (st.position === 'X') return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
        return opts.find((c) => c.available)!.id;
      });
      return run.state.phase === 'won' && run.state.boarded && !run.state.hasAir;
    });

    const run = playGame('morning', seed, (st, opts) => {
      if (st.position === 'A') return 'go:H1';
      if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
      if (st.position === 'J') return 'go:X';
      if (st.position === 'X') return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
      return opts.find((c) => c.available)!.id;
    });

    expect(run.state.phase).toBe('won');
    expect(run.state.boarded).toBe(true);
    expect(run.state.hasAir).toBe(false);
    expect(run.state.supplies).toBeGreaterThanOrEqual(0);
    expect(run.state.route).toContain('P');
    expect(run.state.route).toContain('X');
    expect(run.state.route).toContain('Z');
    expect(restore(serialize(run.state))).toEqual(run.state);
  });

  it('wins on evening chart via marsh road and one-time airlift', () => {
    const seed = findSeed((s) => {
      const run = playGame('evening', s, (st, opts) => {
        if (st.position === 'A') return 'go:L1';
        if (st.position === 'J') return 'go:X';
        if (st.position === 'X') return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
        return opts.find((c) => c.available)!.id;
      });
      return run.state.phase === 'won' && !run.state.hasAir && run.events.some((e) => e.nextPenalty > 0);
    });

    const run = playGame('evening', seed, (st, opts) => {
      if (st.position === 'A') return 'go:L1';
      if (st.position === 'J') return 'go:X';
      if (st.position === 'X') return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
      return opts.find((c) => c.available)!.id;
    });

    expect(run.state.phase).toBe('won');
    expect(run.state.hasAir).toBe(false);
    expect(run.state.route).toContain('L1');
    expect(run.state.route).toContain('X');
    expect(run.state.route).toContain('Z');
    expect(restore(serialize(run.state))).toEqual(run.state);
  });

  it('wins on fog chart by boarding the round-4 ferry', () => {
    const seed = findSeed((s) => {
      const run = playGame('fog', s, (st, opts) => {
        if (st.position === 'A') return 'go:H1';
        if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
        if (st.position === 'J') return 'go:C1';
        return opts.find((c) => c.available)!.id;
      });
      return run.state.phase === 'won' && run.state.boarded;
    });

    const run = playGame('fog', seed, (st, opts) => {
      if (st.position === 'A') return 'go:H1';
      if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
      if (st.position === 'J') return 'go:C1';
      return opts.find((c) => c.available)!.id;
    });

    expect(run.state.phase).toBe('won');
    expect(run.state.boarded).toBe(true);
    expect(run.state.log.some((entry) => entry.kind === 'ferry' && entry.round === 4)).toBe(true);
  });

  it('loses cleanly after round 6 when failing to reach I, and confirms round-6 event cards before losing', () => {
    const seedWithRound6Event = findSeed((s) => {
      const run = playGame('morning', s, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
      return run.state.phase === 'lost' && run.round6EventSeen;
    });

    const runEvent = playGame('morning', seedWithRound6Event, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
    expect(runEvent.state.phase).toBe('lost');
    expect(runEvent.state.round).toBe(6);
    expect(runEvent.state.pending).toBeNull();
    expect(runEvent.round6EventSeen).toBe(true);
    expect(runEvent.state.position).not.toBe('I');
    expect(restore(serialize(runEvent.state))).toEqual(runEvent.state);

    const seedPlainLoss = findSeed((s) => {
      const run = playGame('morning', s, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
      return run.state.phase === 'lost' && !run.round6EventSeen;
    });

    const runPlain = playGame('morning', seedPlainLoss, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
    expect(runPlain.state.phase).toBe('lost');
    expect(runPlain.state.round).toBe(6);
    expect(runPlain.round6EventSeen).toBe(false);
    expect(restore(serialize(runPlain.state))).toEqual(runPlain.state);
  });

  it('guarantees at least 1 step when marsh penalty meets a D6 roll of 1', () => {
    const seed = findSeed((s) => {
      const run = playGame('morning', s, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
      return run.rolledOneWithPenalty;
    });

    const run = playGame('morning', seed, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
    expect(run.rolledOneWithPenalty).toBe(true);
    expect(run.state.log.some((entry) => entry.kind === 'roll' && entry.text.includes('保底可走 1 步'))).toBe(true);
  });

  it('only draws landing events when stopping (remaining === 0), never when passing through', () => {
    const seed = findSeed((s) => {
      const run = playGame('morning', s, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
      return run.passedEventNodes.length >= 2 && run.events.length >= 1;
    });

    const run = playGame('morning', seed, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'));
    expect(run.passedEventNodes.length).toBeGreaterThanOrEqual(2);
    expect(run.events.length).toBeGreaterThanOrEqual(1);
    expect(run.state.log.filter((e) => e.kind === 'event' || e.kind === 'office')).toHaveLength(run.events.length);
  });
});

describe('ferry timing, no overdraft, one-time airlift, and strict dispatch validation', () => {
  it('blocks ferry before/after ferryRound or with 0 supplies and always preserves land exit go:L4', () => {
    // Before ferry round (fog ferryRound = 4, currently round 2)
    const earlyAtP: GameState = {
      ...createGame('fog', 10),
      phase: 'move',
      round: 2,
      position: 'P',
      rolled: 5,
      remaining: 1,
      supplies: 3,
      route: ['S', 'A', 'H1', 'H2', 'P'],
      version: 5,
    };
    const earlyFerry = choices(earlyAtP).find((c) => c.id === 'ferry');
    expect(earlyFerry).toMatchObject({ available: false, cost: 1 });
    expect(earlyFerry?.reason).toContain('第 4 轮');
    expect(dispatch(earlyAtP, 'ferry', earlyAtP.version)).toBeNull();
    const earlyDetour = dispatch(earlyAtP, 'go:L4', earlyAtP.version);
    expect(earlyDetour?.state.position).toBe('L4');
    expect(earlyDetour?.state.supplies).toBe(3);

    // After ferry round (morning ferryRound = 2, currently round 3)
    const lateAtP: GameState = {
      ...earlyAtP,
      preset: 'morning',
      round: 3,
    };
    const lateFerry = choices(lateAtP).find((c) => c.id === 'ferry');
    expect(lateFerry?.available).toBe(false);
    expect(lateFerry?.reason).toContain('离港');
    expect(dispatch(lateAtP, 'ferry', lateAtP.version)).toBeNull();
    expect(dispatch(lateAtP, 'go:L4', lateAtP.version)?.state.position).toBe('L4');

    // On ferry round, but 0 supplies -> no overdraft!
    const brokeAtP: GameState = {
      ...earlyAtP,
      preset: 'morning',
      round: 2,
      supplies: 0,
    };
    const brokeFerry = choices(brokeAtP).find((c) => c.id === 'ferry');
    expect(brokeFerry?.available).toBe(false);
    expect(brokeFerry?.reason).toContain('物资不足');
    expect(dispatch(brokeAtP, 'ferry', brokeAtP.version)).toBeNull();
    expect(dispatch(brokeAtP, 'go:L4', brokeAtP.version)?.state.supplies).toBe(0);
  });

  it('blocks airlift when supplies < 3 or already used, and always preserves walk exit go:C2', () => {
    const lowSuppliesAtX: GameState = {
      ...createGame('morning', 10),
      phase: 'move',
      round: 3,
      position: 'X',
      rolled: 4,
      remaining: 2,
      supplies: 2,
      hasAir: true,
      boarded: true,
      route: ['S', 'A', 'H1', 'H2', 'P', 'J', 'X'],
      version: 9,
    };
    const lowAir = choices(lowSuppliesAtX).find((c) => c.id === 'air');
    expect(lowAir).toMatchObject({ available: false, cost: 3 });
    expect(dispatch(lowSuppliesAtX, 'air', lowSuppliesAtX.version)).toBeNull();
    const walkOut = dispatch(lowSuppliesAtX, 'go:C2', lowSuppliesAtX.version);
    expect(walkOut?.state.position).toBe('C2');
    expect(walkOut?.state.supplies).toBe(2);

    const usedAirAtX: GameState = {
      ...lowSuppliesAtX,
      supplies: 5,
      hasAir: false,
    };
    const usedAir = choices(usedAirAtX).find((c) => c.id === 'air');
    expect(usedAir?.available).toBe(false);
    expect(usedAir?.reason).toContain('已使用');
    expect(dispatch(usedAirAtX, 'air', usedAirAtX.version)).toBeNull();
    expect(dispatch(usedAirAtX, 'go:C2', usedAirAtX.version)?.state.position).toBe('C2');
  });

  it('clamps negative landing event supply deltas at 0 (no overdraft)', () => {
    // Find a seed whose first event draw at H2 is h2-customs (supplyDelta: -1)
    const customsSeed = findSeed((s) => {
      const st: GameState = {
        ...createGame('morning', s),
        phase: 'move',
        round: 1,
        position: 'H1',
        rolled: 3,
        remaining: 1,
        supplies: 0,
        route: ['S', 'A', 'H1'],
        version: 3,
      };
      const res = dispatch(st, 'go:H2', st.version);
      return res?.state.pending?.id === 'h2-customs';
    });

    const st: GameState = {
      ...createGame('morning', customsSeed),
      phase: 'move',
      round: 1,
      position: 'H1',
      rolled: 3,
      remaining: 1,
      supplies: 0,
      route: ['S', 'A', 'H1'],
      version: 3,
    };
    const res = dispatch(st, 'go:H2', st.version);
    expect(res?.state.phase).toBe('event');
    expect(res?.state.pending?.supplyDelta).toBe(-1);
    expect(res?.state.supplies).toBe(0);
  });

  it('rejects out-of-phase, illegal-step, backward, and wrong-version dispatches', () => {
    const start = deepFreeze(createGame('morning', 42));
    // Cannot move or ack before rolling
    expect(choices(start)).toEqual([]);
    expect(dispatch(start, 'go:A', 0)).toBeNull();
    expect(dispatch(start, 'ferry', 0)).toBeNull();
    expect(dispatch(start, 'air', 0)).toBeNull();
    expect(dispatch(start, 'ack', 0)).toBeNull();
    // Wrong expectedVersion
    expect(dispatch(start, 'roll', 1)).toBeNull();
    expect(dispatch(start, 'roll', -1)).toBeNull();

    // Valid roll
    const afterRoll = dispatch(start, 'roll', 0)!;
    expect(afterRoll).not.toBeNull();
    // Cannot roll twice or ack during move
    expect(dispatch(afterRoll.state, 'roll', afterRoll.state.version)).toBeNull();
    expect(dispatch(afterRoll.state, 'ack', afterRoll.state.version)).toBeNull();
    // Cannot teleport to non-adjacent node or use ferry/air at S
    expect(dispatch(afterRoll.state, 'go:L1', afterRoll.state.version)).toBeNull();
    expect(dispatch(afterRoll.state, 'go:I', afterRoll.state.version)).toBeNull();
    expect(dispatch(afterRoll.state, 'ferry', afterRoll.state.version)).toBeNull();
    expect(dispatch(afterRoll.state, 'air', afterRoll.state.version)).toBeNull();

    // Move S -> A, then verify cannot go backwards to S
    const atA = dispatch(afterRoll.state, 'go:A', afterRoll.state.version)!;
    expect(atA.state.position).toBe('A');
    if (atA.state.phase === 'move') {
      expect(dispatch(atA.state, 'go:S', atA.state.version)).toBeNull();
    }
  });
});

describe('save serialization and replay verification', () => {
  it('rejects corrupted, truncated, or tampered saves via deterministic replay', () => {
    expect(restore('')).toBeNull();
    expect(restore('{bad json')).toBeNull();
    expect(restore('null')).toBeNull();
    expect(restore('[]')).toBeNull();

    const start = createGame('morning', 12);
    const rolled = dispatch(start, 'roll', 0)!.state;
    const moved = dispatch(rolled, 'go:A', 1)!.state;
    const raw = serialize(moved);
    expect(restore(raw)).toEqual(moved);

    // Tamper with supplies
    const tamperedSupplies = JSON.parse(raw);
    tamperedSupplies.supplies = 99;
    expect(restore(JSON.stringify(tamperedSupplies))).toBeNull();

    // Tamper with rolled / remaining
    const tamperedRemaining = JSON.parse(raw);
    tamperedRemaining.remaining += 1;
    expect(restore(JSON.stringify(tamperedRemaining))).toBeNull();

    // Tamper with route (illegal jump)
    const tamperedRoute = JSON.parse(raw);
    tamperedRoute.route = ['S', 'I'];
    tamperedRoute.position = 'I';
    tamperedRoute.phase = 'won';
    expect(restore(JSON.stringify(tamperedRoute))).toBeNull();

    // Tamper with version
    const tamperedVersion = JSON.parse(raw);
    tamperedVersion.version = 10;
    expect(restore(JSON.stringify(tamperedVersion))).toBeNull();

    // Tamper with extra field
    const extraKey = JSON.parse(raw);
    extraKey.cheat = true;
    expect(restore(JSON.stringify(extraKey))).toBeNull();

    // Tamper with log text
    const tamperedLog = JSON.parse(raw);
    tamperedLog.log[0].text = '伪造日志';
    expect(restore(JSON.stringify(tamperedLog))).toBeNull();
  });

  it('matches documented QA golden seeds for ferry+air win, marsh+air win, missed-ferry boundary, and round-6 event loss', () => {
    // Golden Seed 1: morning / seed 2 -> H2(+1) + Round 2 Ferry + Airlift win in round 4 with 5 remaining
    const ferryAirWin = playGame('morning', 2, (st, opts) => {
      if (st.position === 'A') return 'go:H1';
      if (st.position === 'P') return opts.find((c) => c.id === 'ferry' && c.available)?.id ?? 'go:L4';
      if (st.position === 'J') return 'go:X';
      return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
    }, 'classic');
    expect(ferryAirWin.rolls).toEqual([3, 6, 2, 6]);
    expect(ferryAirWin.state.phase).toBe('won');
    expect(ferryAirWin.state.round).toBe(4);
    expect(ferryAirWin.state.remaining).toBe(5);
    expect(ferryAirWin.state.supplies).toBe(0);
    expect(ferryAirWin.state.boarded).toBe(true);
    expect(ferryAirWin.state.hasAir).toBe(false);
    expect(ferryAirWin.state.route).toEqual(['S', 'A', 'H1', 'H2', 'P', 'J', 'X', 'Z', 'E1', 'E2', 'E3', 'E4', 'I']);

    // Golden Seed 2: evening / seed 1 -> passes L1/L2 without event, lands L3 marsh(-1), airlifts X->Z, wins round 4
    const marshAirWin = playGame('evening', 1, (st, opts) => {
      if (st.position === 'A') return 'go:L1';
      if (st.position === 'J') return 'go:X';
      return opts.find((c) => c.id === 'air' && c.available)?.id ?? 'go:C2';
    }, 'classic');
    expect(marshAirWin.rolls).toEqual([4, 5, 2, 6]);
    expect(marshAirWin.passedEventNodes).toEqual(['L1', 'L2']);
    expect(marshAirWin.events.map((e) => e.id)).toEqual(['marsh-mud']);
    expect(marshAirWin.state.phase).toBe('won');
    expect(marshAirWin.state.round).toBe(4);
    expect(marshAirWin.state.remaining).toBe(2);
    expect(marshAirWin.state.hasAir).toBe(false);
    expect(marshAirWin.state.supplies).toBe(0);

    // Golden Seed 3: morning / seed 6 -> arrives at P on round 2 with 0 remaining, so ferry departs on round 3 -> go:L4
    const missedFerryAtZero = playGame('morning', 6, (st, opts) => {
      if (st.position === 'A') return 'go:H1';
      if (st.position === 'P') {
        expect(st.round).toBe(3);
        const ferry = opts.find((c) => c.id === 'ferry');
        expect(ferry?.available).toBe(false);
        return 'go:L4';
      }
      return 'go:C1';
    }, 'classic');
    expect(missedFerryAtZero.rolls).toEqual([3, 1, 3, 6, 4]);
    expect(missedFerryAtZero.state.boarded).toBe(false);
    expect(missedFerryAtZero.state.route).toContain('P');
    expect(missedFerryAtZero.state.route).toContain('L4');
    expect(missedFerryAtZero.state.phase).toBe('won');

    // Golden Seed 4: morning / seed 299 -> marsh penalty + roll-1 min-1-step + round-6 C2 event confirmed before loss
    const round6EventLoss = playGame('morning', 299, (st) => (st.position === 'A' ? 'go:L1' : 'go:C1'), 'classic');
    expect(round6EventLoss.rolls).toEqual([2, 1, 1, 3, 2, 1]);
    expect(round6EventLoss.rolledOneWithPenalty).toBe(true);
    expect(round6EventLoss.round6EventSeen).toBe(true);
    expect(round6EventLoss.events.map((e) => `${e.round}:${e.position}:${e.id}`)).toEqual([
      '1:L1:marsh-mud',
      '2:L2:l2-quartermaster',
      '3:L3:marsh-fog',
      '6:C2:c2-airdrop',
    ]);
    expect(round6EventLoss.state.phase).toBe('lost');
    expect(round6EventLoss.state.round).toBe(6);
    expect(round6EventLoss.state.position).toBe('C2');
    expect(round6EventLoss.state.supplies).toBe(5);
    for (const snap of round6EventLoss.snapshots) {
      expect(restore(snap)).not.toBeNull();
    }
  });
});

import type { Choice, GameAction, GameState, PresetId, Ruleset } from '../../src/game/contracts';

export interface RulesModule {
  createGame(preset: PresetId, seed: number, ruleset?: Ruleset): GameState;
  choices(state: GameState): readonly Choice[];
  dispatch(
    state: GameState,
    action: GameAction,
    expectedVersion?: number,
  ): { state: GameState } | null;
  serialize(state: GameState): string;
  restore(raw: string): GameState | null;
}

export type ReplayPolicy = (state: GameState, options: readonly Choice[]) => string | undefined;

export interface ReplayCheckpoint {
  key: string;
  preset: PresetId;
  seed: number;
  state: GameState;
  serialized: string;
}

export interface CheckpointOptions {
  maxSeed?: number;
  rules?: RulesModule;
  ruleset?: Ruleset;
}

let loadedRules: Promise<RulesModule> | null = null;
const checkpointCache = new Map<string, Promise<ReplayCheckpoint>>();

export async function loadRules(): Promise<RulesModule> {
  // @ts-ignore The project-relative rules module appears after integration.
  loadedRules ??= import('../../src/game/index')
    .then((module) => module as unknown as RulesModule)
    .catch((error: unknown) => {
      throw new Error(
        `Cannot load ../../src/game/index; integration must provide the rules module. ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
  return loadedRules;
}

function available(options: readonly Choice[], id: string): string | undefined {
  return options.find((option) => option.id === id && option.available)?.id;
}

function firstAvailable(options: readonly Choice[]): string | undefined {
  return options.find((option) => option.available)?.id;
}

export const LAND_POLICY: ReplayPolicy = (state, options) => {
  if (state.position === 'A') return available(options, 'go:L1') ?? firstAvailable(options);
  if (state.position === 'P') return available(options, 'go:L4') ?? firstAvailable(options);
  if (state.position === 'J') return available(options, 'go:C1') ?? firstAvailable(options);
  if (state.position === 'X') return available(options, 'go:C2') ?? firstAvailable(options);
  return firstAvailable(options);
};

export const HARBOR_POLICY: ReplayPolicy = (state, options) => {
  if (state.position === 'A') return available(options, 'go:H1') ?? firstAvailable(options);
  if (state.position === 'P') return available(options, 'ferry') ?? firstAvailable(options);
  if (state.position === 'J') return available(options, 'go:C1') ?? firstAvailable(options);
  if (state.position === 'X') return available(options, 'go:C2') ?? firstAvailable(options);
  return firstAvailable(options);
};

export const P_AFTER_FERRY_POLICY: ReplayPolicy = (state, options) => {
  if (state.position === 'A') return available(options, 'go:H1') ?? firstAvailable(options);
  if (state.position === 'P') return available(options, 'go:L4') ?? firstAvailable(options);
  if (state.position === 'J') return available(options, 'go:C1') ?? firstAvailable(options);
  if (state.position === 'X') return available(options, 'go:C2') ?? firstAvailable(options);
  return firstAvailable(options);
};

export const AIR_POLICY: ReplayPolicy = (state, options) => {
  if (state.position === 'A') return available(options, 'go:L1') ?? firstAvailable(options);
  if (state.position === 'P') return available(options, 'go:L4') ?? firstAvailable(options);
  if (state.position === 'J') return available(options, 'go:X') ?? firstAvailable(options);
  if (state.position === 'X') return available(options, 'air') ?? firstAvailable(options);
  return firstAvailable(options);
};

export const FERRY_TO_AIR_POLICY: ReplayPolicy = (state, options) => {
  if (state.position === 'A') return available(options, 'go:H1') ?? firstAvailable(options);
  if (state.position === 'P') return available(options, 'ferry') ?? firstAvailable(options);
  if (state.position === 'J') return available(options, 'go:X') ?? firstAvailable(options);
  if (state.position === 'X') return available(options, 'go:C2') ?? firstAvailable(options);
  return firstAvailable(options);
};

function simulate(
  rules: RulesModule,
  preset: PresetId,
  seed: number,
  predicate: (state: GameState) => boolean,
  policy: ReplayPolicy,
  ruleset: Ruleset,
): GameState | null {
  let state = rules.createGame(preset, seed, ruleset);
  for (let step = 0; step < 100; step += 1) {
    if (predicate(state)) return state;
    if (state.phase === 'won' || state.phase === 'lost') return null;

    let action: string;
    if (state.phase === 'roll') {
      action = 'roll';
    } else if (state.phase === 'event') {
      action = 'ack';
    } else if (state.phase === 'move') {
      const options = rules.choices(state);
      if (options.length === 0) return null;
      const chosen = policy(state, options);
      if (!chosen) return null;
      action = chosen;
    } else {
      return null;
    }

    const result = rules.dispatch(state, action as GameAction, state.version);
    if (!result) return null;
    state = result.state;
  }
  return null;
}

function assertRestorable(rules: RulesModule, state: GameState): string {
  const serialized = rules.serialize(state);
  const restored = rules.restore(serialized);
  if (!restored || JSON.stringify(restored) !== JSON.stringify(state)) {
    throw new Error('Generated checkpoint does not survive the production restore replay');
  }
  return serialized;
}

async function findCheckpoint(
  key: string,
  preset: PresetId,
  predicate: (state: GameState) => boolean,
  policy: ReplayPolicy,
  options: CheckpointOptions,
): Promise<ReplayCheckpoint> {
  const rules = options.rules ?? (await loadRules());
  const maxSeed = options.maxSeed ?? 50_000;
  for (let seed = 1; seed <= maxSeed; seed += 1) {
    // Preserve original transport and special-event fixtures; new cases opt into office rules.
    const state = simulate(rules, preset, seed, predicate, policy, options.ruleset ?? 'classic');
    if (!state) continue;
    return {
      key,
      preset,
      seed,
      state,
      serialized: assertRestorable(rules, state),
    };
  }
  throw new Error(`No legal ${key} checkpoint found for ${preset} within seeds 1..${maxSeed}`);
}

/**
 * Search a legal seed and action path, then prove the resulting state round-trips
 * through the real restore implementation before tests inject it.
 */
export function checkpoint(
  key: string,
  preset: PresetId,
  predicate: (state: GameState) => boolean,
  policy: ReplayPolicy = LAND_POLICY,
  options: CheckpointOptions = {},
): Promise<ReplayCheckpoint> {
  let pending = checkpointCache.get(key);
  if (!pending) {
    pending = findCheckpoint(key, preset, predicate, policy, options);
    checkpointCache.set(key, pending);
  }
  return pending;
}

export async function resultForSeed(
  preset: PresetId,
  seed: number,
  policy: ReplayPolicy = LAND_POLICY,
  rulesOverride?: RulesModule,
): Promise<ReplayCheckpoint> {
  const rules = rulesOverride ?? (await loadRules());
  let state = rules.createGame(preset, seed);
  for (let step = 0; step < 100; step += 1) {
    if (state.phase === 'won' || state.phase === 'lost') break;
    let action: string;
    if (state.phase === 'roll') {
      action = 'roll';
    } else if (state.phase === 'event') {
      action = 'ack';
    } else {
      const options = rules.choices(state);
      const chosen = policy(state, options);
      if (!chosen) throw new Error(`No legal action while producing result for seed ${seed}`);
      action = chosen;
    }
    const result = rules.dispatch(state, action as GameAction, state.version);
    if (!result) throw new Error(`Replay rejected while producing result for seed ${seed}`);
    state = result.state;
  }
  if (state.phase !== 'won' && state.phase !== 'lost') {
    throw new Error(`Seed ${seed} did not reach a result`);
  }
  return {
    key: `result:${preset}:${seed}`,
    preset,
    seed,
    state,
    serialized: assertRestorable(rules, state),
  };
}

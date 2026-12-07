import type { PresetId } from '../../src/game/contracts';
import {
  AIR_POLICY,
  FERRY_TO_AIR_POLICY,
  HARBOR_POLICY,
  LAND_POLICY,
  P_AFTER_FERRY_POLICY,
  checkpoint,
  type ReplayCheckpoint,
} from './replay';

export function forkA(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'fork-a-remaining-4',
    'morning',
    (state) =>
      state.position === 'A' && state.phase === 'move' && state.round === 2 && state.remaining === 4,
    LAND_POLICY,
  );
}

export function armyLeg(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'army-leg-a-remaining-6',
    'morning',
    (state) =>
      state.position === 'A' && state.phase === 'move' && state.round === 2 && state.remaining === 6,
    LAND_POLICY,
  );
}

export function l2EventStop(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'l1-to-l2-event',
    'morning',
    (state) =>
      state.position === 'L1' && state.phase === 'move' && state.round === 1 && state.remaining === 1,
    LAND_POLICY,
  );
}

export function l2PassThrough(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'l1-pass-l2-l3',
    'morning',
    (state) =>
      state.position === 'L1' && state.phase === 'move' && state.round === 1 && state.remaining === 3,
    LAND_POLICY,
  );
}

export function aRoundTwoRoll(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'a-round-2-roll',
    'morning',
    (state) => state.position === 'A' && state.phase === 'roll' && state.round === 2,
    LAND_POLICY,
  );
}

export function morningFerry(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'p-morning-ferry-remaining-2',
    'morning',
    (state) =>
      state.position === 'P' &&
      state.phase === 'move' &&
      state.round === 2 &&
      state.remaining === 2 &&
      state.supplies >= 1,
    HARBOR_POLICY,
  );
}

export function airfieldReady(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'x-air-ready-remaining-3',
    'morning',
    (state) =>
      state.position === 'X' &&
      state.phase === 'move' &&
      state.supplies === 3 &&
      state.hasAir &&
      state.remaining === 3,
    AIR_POLICY,
  );
}

export function airfieldAfterFerry(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'x-after-ferry-supplies-2',
    'morning',
    (state) =>
      state.position === 'X' &&
      state.phase === 'move' &&
      state.supplies === 2 &&
      state.hasAir &&
      state.remaining === 2,
    FERRY_TO_AIR_POLICY,
  );
}

export function bridgeE4OnRoundSix(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'e4-round-6-with-points',
    'morning',
    (state) =>
      state.position === 'E4' &&
      state.phase === 'move' &&
      state.round === 6 &&
      state.remaining >= 2,
    AIR_POLICY,
  );
}

export function roundSixC1Roll(): Promise<ReplayCheckpoint> {
  return checkpoint(
    'c1-round-6-roll',
    'morning',
    (state) => state.position === 'C1' && state.phase === 'roll' && state.round === 6,
    LAND_POLICY,
  );
}

export function dockInFerryRound(
  preset: PresetId,
  ferryRound: number,
): Promise<ReplayCheckpoint> {
  return checkpoint(
    `${preset}-dock-round-${ferryRound}`,
    preset,
    (state) =>
      state.position === 'P' &&
      state.phase === 'move' &&
      state.round === ferryRound &&
      state.remaining === 2 &&
      state.supplies === 3,
    HARBOR_POLICY,
  );
}

export function dockAfterFerryRound(
  preset: PresetId,
  ferryRound: number,
): Promise<ReplayCheckpoint> {
  return checkpoint(
    `${preset}-dock-after-round-${ferryRound}`,
    preset,
    (state) =>
      state.position === 'P' &&
      state.phase === 'move' &&
      state.round === ferryRound + 1 &&
      state.remaining === 2 &&
      state.supplies === 3,
    P_AFTER_FERRY_POLICY,
  );
}

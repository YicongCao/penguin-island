export type NodeId = 'S' | 'A' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'H1' | 'H2' | 'P' | 'J' | 'C1' | 'C2' | 'C3' | 'X' | 'Z' | 'E1' | 'E2' | 'E3' | 'E4' | 'I';
export type PresetId = 'morning' | 'evening' | 'fog';
export type Phase = 'roll' | 'move' | 'event' | 'won' | 'lost';
export type Travel = 'walk' | 'ferry' | 'air';
export type MoveId = `go:${NodeId}` | 'ferry' | 'air';
export type GameAction = 'roll' | 'ack' | MoveId;
export type Ruleset = 'classic' | 'office';
export interface Preset { id: PresetId; name: string; ferryRound: number }
export interface Choice {
  id: MoveId; to: NodeId; kind: Travel; label: string;
  cost: number; available: boolean; reason?: string;
}
export interface LandingEvent {
  id: string; title: string; text: string; effectLabel: string;
  art: 'crate' | 'marsh' | 'wave' | 'ticket';
  supplyDelta: number; nextPenalty: number;
}
export interface GameLog {
  round: number; text: string; kind: 'roll' | Travel | 'event' | 'office';
}
export interface GameState {
  preset: PresetId; seed: number; phase: Phase; round: number; position: NodeId;
  rolled: number; remaining: number; supplies: number; hasAir: boolean; boarded: boolean;
  pending: LandingEvent | null; penalty: number; route: NodeId[]; log: GameLog[];
  version: number; ruleset: Ruleset;
}
export interface DispatchResult {
  state: GameState; travel?: { kind: Travel; from: NodeId; to: NodeId }; rolled?: number;
}

// src/game/index.ts exports PRESETS: readonly Preset[], NAMES: Readonly<Record<NodeId,string>>,
// createGame(preset: PresetId, seed: number): GameState, choices(state): readonly Choice[],
// dispatch(state, action, expectedVersion?): DispatchResult | null,
// serialize(state): string and restore(raw: string): GameState | null, plus all types above.

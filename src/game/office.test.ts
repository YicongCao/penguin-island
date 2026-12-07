import { describe, expect, it } from 'vitest';
import { BOARD_EDGES, NODE_EVENT_POOL } from './board';
import { isOfficeEvent } from './events';
import { PRESETS, choices, createGame, dispatch, restore, serialize, type GameState, type PresetId, type Ruleset } from './index';
import { rollDieForRound, triggersOfficeEvent } from './rng';

function voyage(preset: PresetId, seed: number, navy: boolean, air: boolean, ruleset?: Ruleset) {
  let state = createGame(preset, seed, ruleset);
  const stops: { before: GameState; after: GameState }[] = [];
  while (state.phase !== 'won' && state.phase !== 'lost') {
    if (state.phase === 'roll' || state.phase === 'event') {
      state = dispatch(state, state.phase === 'roll' ? 'roll' : 'ack')!.state;
      continue;
    }
    const available = choices(state).filter((option) => option.available);
    const preferred = state.position === 'A' && navy ? 'go:H1' : state.position === 'J' && air ? 'go:X'
      : state.position === 'X' && air ? 'air' : state.position === 'P' && navy ? 'ferry' : undefined;
    const action = available.find(({ id }) => id === preferred) ?? available.find(({ kind }) => kind === 'walk')!;
    const before = state;
    state = dispatch(state, action.id)!.state;
    if (state.phase !== 'move') stops.push({ before, after: state });
  }
  return stops;
}

describe('office landing events', () => {
  it('draws only on final landings, forces the third silent stop, and keeps special pools and dice separate', () => {
    let forced = 0, misses = 0, sixthRoundLosses = 0, finishWins = 0;
    const allCards = new Set<string>();
    for (let seed = 0; seed < 128; seed += 1) {
      let silent = 0;
      const cards = new Set<string>();
      for (const { before, after } of voyage('morning', seed, true, true)) {
        expect(before.rolled).toBe(rollDieForRound(seed, before.round));
        if (after.position === 'I') {
          expect(after.phase).toBe('won');
          expect(after.pending).toBeNull();
          finishWins += 1;
          continue;
        }
        expect(before.remaining).toBe(1);
        const special = Boolean(NODE_EVENT_POOL[after.position]);
        const triggered = triggersOfficeEvent(seed, before.round);
        if (special) {
          expect(after.pending).not.toBeNull();
          expect(isOfficeEvent(after.pending)).toBe(false);
        } else if (silent === 2 || triggered) {
          const card = after.pending!;
          expect(isOfficeEvent(card)).toBe(true);
          expect(cards.has(card.id)).toBe(false);
          cards.add(card.id);
          allCards.add(card.id);
          expect(card.nextPenalty).toBe(0);
          expect(Math.abs(card.supplyDelta)).toBeLessThanOrEqual(1);
          const cost = BOARD_EDGES[before.position].find((edge) => edge.to === after.position)!.cost;
          expect(after.supplies).toBe(Math.max(0, before.supplies - cost + card.supplyDelta));
          const restored = restore(serialize(after))!;
          expect(restored).toEqual(after);
          const acknowledged = dispatch(restored, 'ack')!.state;
          expect(acknowledged.supplies).toBe(after.supplies);
          expect(acknowledged.log).toEqual(after.log);
          expect(dispatch(acknowledged, 'ack')).toBeNull();
          if (!triggered) forced += 1;
          if (before.round === 6) {
            expect(acknowledged.phase).toBe('lost');
            sixthRoundLosses += 1;
          }
        } else {
          expect(after.pending).toBeNull();
          misses += 1;
        }
        silent = after.pending ? 0 : silent + 1;
      }
    }
    expect(allCards.size).toBe(8);
    expect(forced).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
    expect(sixthRoundLosses).toBeGreaterThan(0);
    expect(finishWins).toBeGreaterThan(0);
  });

  it('keeps released saves on classic rules and rejects a changed ruleset or card result', () => {
    for (const { after } of voyage('evening', 1, false, true, 'classic')) {
      const raw = serialize(after);
      expect(JSON.parse(raw)).not.toHaveProperty('ruleset');
      expect(restore(raw)).toEqual(after);
      expect(after.log.some(({ kind }) => kind === 'office')).toBe(false);
    }
    const office = voyage('evening', 1, false, true).find(({ after }) => isOfficeEvent(after.pending))!.after;
    const parsed = JSON.parse(serialize(office));
    expect(restore(JSON.stringify({ ...parsed, ruleset: 'classic' }))).toBeNull();
    expect(restore(JSON.stringify({ ...parsed, pending: { ...parsed.pending, supplyDelta: 5 } }))).toBeNull();
    const { ruleset: _, ...untagged } = parsed;
    expect(restore(JSON.stringify(untagged))).toBeNull();
  });

  it.each([[false, false], [true, false], [false, true], [true, true]])('raises event density (navy %s, air %s)', (navy, air) => {
    const measure = (ruleset: Ruleset) => {
      let stops = 0, events = 0, noEvents = 0;
      for (const { id } of PRESETS) {
        for (let seed = 0; seed < 512; seed += 1) {
          const landings = voyage(id, seed, navy, air, ruleset).filter(({ after }) => after.position !== 'I');
          const count = landings.filter(({ after }) => after.pending).length;
          stops += landings.length;
          events += count;
          noEvents += Number(count === 0);
        }
      }
      return { rate: events / stops, average: events / (PRESETS.length * 512), noEvents: noEvents / (PRESETS.length * 512) };
    };
    const classic = measure('classic');
    const office = measure('office');
    expect(office.rate).toBeGreaterThan(classic.rate + 0.25);
    expect(office.average).toBeGreaterThan(1.7);
    // A fast win can have fewer than three non-finish landings, before the guarantee can fire.
    expect(office.noEvents).toBeLessThan(0.10);
    expect(office.noEvents).toBeLessThan(classic.noEvents / 4);
  });
});

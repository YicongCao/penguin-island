import type { Page } from '@playwright/test';
import type { PresetId } from '../src/game/contracts';
import {
  airfieldAfterFerry,
  airfieldReady,
  armyLeg,
  bridgeE4OnRoundSix,
  dockAfterFerryRound,
  dockInFerryRound,
  forkA,
  l2EventStop,
  l2PassThrough,
  morningFerry,
  roundSixC1Roll,
} from './support/checkpoints';
import { expect, test } from './support/fixtures';
import { resultForSeed } from './support/replay';
import { readSavedGameState, reloadAndResume, seedCheckpoint } from './support/save';
import {
  actionById,
  assertNoMovementEnabled,
  attributeHistory,
  clickAction,
  enabledActions,
  expectActionRectInsideCanvas,
  finishRound,
  gotoMenu,
  isMovementAction,
  observeAttribute,
  playToResult,
  readCanvas,
  waitForAction,
  waitForAttributeHistory,
  waitForSnapshot,
  type CanvasState,
} from './support/voyage';

function presetForFerryRound(round: number): PresetId {
  if (round === 2) return 'morning';
  if (round === 3) return 'evening';
  if (round === 4) return 'fog';
  throw new Error(`data-ferry-round=${round} does not match a known preset`);
}

async function rollAndRead(page: Page): Promise<number> {
  await observeAttribute(page, 'roll');
  await clickAction(page, 'roll');
  const history = await waitForAttributeHistory(
    page,
    'roll',
    (values) => values.some((value) => Number(value) > 0),
    'a die result',
  );
  const values = history.map(Number).filter((value) => value > 0);
  return values[values.length - 1] as number;
}

async function startFreshWithRollAtLeastTwo(
  page: Page,
): Promise<{ seed: string; preset: PresetId; firstRoll: number }> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (attempt > 0) {
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
    const menu = await gotoMenu(page);
    if (menu.screen === 'menu') {
      const start = actionById(menu, 'start');
      expect(start?.enabled, 'start must be available on a fresh menu').toBe(true);
      await clickAction(page, 'start');
    }
    const ready = await waitForSnapshot(
      page,
      (state) => state.screen === 'game' && state.phase === 'roll' && state.round === 1,
      'a fresh first round',
    );
    const firstRoll = await rollAndRead(page);
    if (firstRoll >= 2) {
      return {
        seed: ready.seed,
        preset: presetForFerryRound(ready.ferryRound),
        firstRoll,
      };
    }
  }
  throw new Error('Could not start a game with a first roll of at least 2');
}

test('菜单开始、存档继续与每轮手掷闸门', async ({ page }) => {
  const menu = await gotoMenu(page);
  expect(menu.screen).toBe('menu');
  expect(menu.canvasCount).toBe(1);
  expect(menu.actions.length).toBeGreaterThan(0);
  for (const action of menu.actions) expectActionRectInsideCanvas(menu, action);
  expect(actionById(menu, 'start')?.enabled).toBe(true);

  await clickAction(page, 'start');
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll' && snapshot.round === 1,
    'the first roll screen',
  );
  state = await waitForAction(page, 'roll');
  expect(state.position).toBe('S');
  expect(state.supplies).toBe(3);
  expect(state.roll).toBe(0);
  expect(state.remaining).toBe(0);
  expect(state.seed).not.toBe('');
  expect(actionById(state, 'roll')?.enabled).toBe(true);
  assertNoMovementEnabled(state);
  const seed = state.seed;

  state = await reloadAndResume(page);
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll' && snapshot.round === 1,
    'the restored first round',
  );
  state = await waitForAction(page, 'roll');
  expect(state.seed).toBe(seed);
  expect(state.position).toBe('S');
  expect(state.supplies).toBe(3);
  expect(state.roll).toBe(0);
  expect(state.remaining).toBe(0);
  assertNoMovementEnabled(state);

  const rolled = await rollAndRead(page);
  expect(rolled).toBeGreaterThanOrEqual(1);
  expect(rolled).toBeLessThanOrEqual(6);
  const live = await readCanvas(page);
  expect(actionById(live, 'roll')?.enabled).not.toBe(true);

  await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      (snapshot.phase === 'choice' ||
        snapshot.phase === 'event' ||
        snapshot.phase === 'won' ||
        snapshot.phase === 'lost' ||
        (snapshot.phase === 'roll' && snapshot.round > 1)),
    'the first movement to stop',
    30_000,
  );
  state = await finishRound(page, 'land');
  if (state.screen === 'result') {
    expect(['won', 'lost']).toContain(state.phase);
  } else {
    expect(state.round).toBe(2);
    expect(state.phase).toBe('roll');
    expect(state.roll).toBe(0);
    expect(state.remaining).toBe(0);
    assertNoMovementEnabled(state);
  }

  const positiveRolls = (await attributeHistory(page, 'roll'))
    .map(Number)
    .filter((value) => value > 0);
  expect(positiveRolls).toHaveLength(1);
  expect(positiveRolls[0]).toBe(rolled);
});

test('从菜单连续玩到结算：不卡在骰点、事件或岔路', async ({ page }) => {
  test.setTimeout(180_000);
  const menu = await gotoMenu(page);
  expect(menu.screen).toBe('menu');
  await clickAction(page, 'start');

  await playToResult(page);
  const state = await waitForAction(page, 'retry');
  expect(state.screen).toBe('result');
  expect(['won', 'lost']).toContain(state.phase);
  expect(state.round).toBeGreaterThanOrEqual(1);
  expect(state.round).toBeLessThanOrEqual(6);
  if (state.phase === 'won') expect(state.position).toBe('I');
  if (state.phase === 'lost') expect(state.round).toBe(6);
  expect(actionById(state, 'retry')?.enabled).toBe(true);
});

test('岔路暂停后从画布继续，港口保留陆路出口', async ({ page }) => {
  const checkpoint = await forkA();
  await seedCheckpoint(page, checkpoint);

  let state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'game' &&
      !snapshot.animating &&
      snapshot.position === 'A' &&
      snapshot.phase === 'choice',
    'the A fork',
  );
  state = await waitForAction(page, 'go:H1');
  const forkIds = enabledActions(state)
    .filter(isMovementAction)
    .map((action) => action.id);
  expect(forkIds).toContain('go:L1');
  expect(forkIds).toContain('go:H1');
  expect(state.remaining).toBe(checkpoint.state.remaining);
  const supplies = checkpoint.state.supplies;

  await clickAction(page, 'go:H1');
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating && snapshot.position === 'P' && snapshot.phase === 'choice',
    'the forced pause at P',
    30_000,
  );
  state = await waitForAction(page, 'ferry');
  expect(state.remaining).toBe(1);
  expect(actionById(state, 'ferry')?.enabled).toBe(true);
  expect(actionById(state, 'go:L4')?.enabled).toBe(true);

  await clickAction(page, 'go:L4');
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      snapshot.position === 'L4' &&
      (snapshot.phase === 'roll' || snapshot.screen === 'result'),
    'the road exit to consume the last point',
    30_000,
  );
  expect(state.screen).toBe('game');
  expect(state.round).toBe(checkpoint.state.round + 1);
  expect(state.phase).toBe('roll');
  expect(state.roll).toBe(0);
  expect(state.supplies).toBe(supplies);
});

test('陆军路线：A 到 J 连续走满，不在路过补给站抽事件', async ({ page }) => {
  const checkpoint = await armyLeg();
  await seedCheckpoint(page, checkpoint);
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'A' && snapshot.phase === 'choice',
    'the army fork',
  );
  const supplies = checkpoint.state.supplies;

  await clickAction(page, 'go:L1');
  const state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      (snapshot.position === 'J' || snapshot.phase === 'roll' || snapshot.screen === 'result'),
    'the full land leg to J',
    30_000,
  );
  expect(state.position).toBe('J');
  expect(state.round).toBe(checkpoint.state.round + 1);
  expect(state.phase).toBe('roll');
  expect(state.supplies).toBe(supplies);
});

test('海军路线：P 登船消耗一格与一箱物资', async ({ page }) => {
  const checkpoint = await morningFerry();
  await seedCheckpoint(page, checkpoint);
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'P' && snapshot.phase === 'choice',
    'the ferry dock',
  );
  state = await waitForAction(page, 'ferry');
  expect(actionById(state, 'ferry')?.enabled).toBe(true);

  await clickAction(page, 'ferry');
  state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position === 'J',
    'the ferry to J',
    30_000,
  );
  state = await waitForAction(page, 'go:C1');
  expect(state.supplies).toBe(checkpoint.state.supplies - 1);
  expect(state.remaining).toBe(checkpoint.state.remaining - 1);
  expect(state.phase).toBe('choice');
  expect(actionById(state, 'go:C1')?.enabled).toBe(true);

  await clickAction(page, 'go:C1');
  state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.round === checkpoint.state.round + 1,
    'the round after the ferry',
    30_000,
  );
  expect(state.position).toBe('C1');
  expect(state.phase).toBe('roll');
  expect(state.supplies).toBe(checkpoint.state.supplies - 1);
});

test('跨动画刷新：登船动作与扣资只落一次', async ({ page }) => {
  const checkpoint = await morningFerry();
  await seedCheckpoint(page, checkpoint);
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'P' && snapshot.phase === 'choice',
    'the dock before the refresh race',
  );

  await clickAction(page, 'ferry', { pauseAfterMs: 0 });
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.animating && snapshot.position === 'J',
    'the ferry crossing in progress',
  );
  await reloadAndResume(page);
  let state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position === 'J' && snapshot.phase === 'choice',
    'the ferry action surviving a mid-animation refresh',
    30_000,
  );
  expect(state.supplies).toBe(checkpoint.state.supplies - 1);
  expect(state.remaining).toBe(checkpoint.state.remaining - 1);
  expect(state.round).toBe(checkpoint.state.round);
  expect(state.phase).toBe('choice');

  state = await reloadAndResume(page);
  state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position === 'J' && snapshot.phase === 'choice',
    'the ferry state after a second refresh',
  );
  expect(state.supplies).toBe(checkpoint.state.supplies - 1);
  expect(state.remaining).toBe(checkpoint.state.remaining - 1);
});

test('空军路线：X 空运消耗 3 箱和支援，不足时保留步行出口', async ({ page }) => {
  test.setTimeout(120_000);
  const ready = await airfieldReady();
  await seedCheckpoint(page, ready);
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'X' && snapshot.phase === 'choice',
    'the airfield',
  );
  expect(actionById(state, 'air')?.enabled).toBe(true);
  expect(actionById(state, 'go:C2')?.enabled).toBe(true);

  await clickAction(page, 'air');
  state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position === 'E2',
    'the airlift and the remaining walk to E2',
    30_000,
  );
  expect(state.supplies).toBe(0);
  expect(state.remaining).toBe(0);
  expect(state.round).toBe(ready.state.round + 1);
  expect(state.phase).toBe('roll');
  const savedAfterAir = await readSavedGameState(page);
  expect(savedAfterAir?.hasAir).toBe(false);

  const afterFerry = await airfieldAfterFerry();
  await seedCheckpoint(page, afterFerry);
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'X' && snapshot.phase === 'choice',
    'the airfield after legally paying the ferry fare',
  );
  expect(afterFerry.state.supplies).toBe(2);
  expect(afterFerry.state.hasAir).toBe(true);
  expect(actionById(state, 'air')?.enabled).not.toBe(true);
  expect(actionById(state, 'go:C2')?.enabled).toBe(true);

  await clickAction(page, 'go:C2');
  state = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position === 'C3',
    'the walking exit from X',
    30_000,
  );
  expect(state.supplies).toBe(2);
  expect(state.round).toBe(afterFerry.state.round + 1);
  expect(state.phase).toBe('roll');
});

test('胜利边界：进入 I 立即结算，即使仍有移动点', async ({ page }) => {
  const checkpoint = await bridgeE4OnRoundSix();
  await seedCheckpoint(page, checkpoint);

  let state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'result' ||
      snapshot.phase === 'won' ||
      (snapshot.position === 'E4' &&
        (snapshot.phase === 'choice' ||
          snapshot.actions.some((action) => action.id === 'go:I' && action.enabled))),
    'the final step toward I',
    30_000,
  );
  if (state.screen !== 'result') {
    await clickAction(page, 'go:I');
  }
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'result' && snapshot.phase === 'won',
    'immediate victory at I',
    30_000,
  );
  expect(state.position).toBe('I');
  expect(state.round).toBe(6);
  expect(checkpoint.state.remaining).toBeGreaterThanOrEqual(2);
  expect(actionById(state, 'retry')?.enabled).toBe(true);
  expect(actionById(state, 'chart')?.enabled).toBe(true);

  state = await reloadAndResume(page);
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'result' && snapshot.phase === 'won',
    'the persisted victory result',
  );
  expect(state.position).toBe('I');
});

test('失败边界：第六轮结束仍未到 I，重试回到同一开局', async ({ page }) => {
  const checkpoint = await roundSixC1Roll();
  await seedCheckpoint(page, checkpoint);
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.round === 6 && snapshot.phase === 'roll',
    'the sixth-round roll gate',
  );
  expect(state.position).toBe('C1');
  assertNoMovementEnabled(state);
  const seed = state.seed;
  expect(seed).toBe(String(checkpoint.state.seed));

  await clickAction(page, 'roll');
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      (snapshot.screen === 'result' && snapshot.phase === 'lost') ||
      snapshot.phase === 'event',
    'the sixth-round timeout',
    30_000,
  );
  if (state.phase === 'event') {
    await clickAction(page, 'ack');
    state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.screen === 'result' && snapshot.phase === 'lost',
      'the sixth-round timeout after its landing event',
      30_000,
    );
  }
  state = await waitForAction(page, 'retry');
  expect(state.round).toBe(6);
  expect(state.position).not.toBe('I');
  expect(state.supplies).toBeGreaterThanOrEqual(0);
  expect(actionById(state, 'retry')?.enabled).toBe(true);

  await clickAction(page, 'retry');
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll' && snapshot.round === 1,
    'the retried first round',
  );
  expect(state.seed).toBe(seed);
  expect(state.position).toBe('S');
  expect(state.supplies).toBe(3);
  expect(state.roll).toBe(0);
  expect(state.remaining).toBe(0);
  assertNoMovementEnabled(state);
});

test('同一局重试复现骰点，换岔路不改变后续骰点序列', async ({ page }) => {
  test.setTimeout(240_000);
  const { seed, preset, firstRoll } = await startFreshWithRollAtLeastTwo(page);
  await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      snapshot.position === 'A' &&
      (snapshot.phase === 'choice' ||
        snapshot.actions.some((action) => action.id === 'go:L1' && action.enabled)),
    'the first A choice',
  );

  await clickAction(page, 'go:L1');
  let state = await finishRound(page, 'land');
  expect(state.screen).toBe('game');
  expect(state.round).toBe(2);
  expect(state.phase).toBe('roll');
  const secondRollLand = await rollAndRead(page);

  const forcedResult = await resultForSeed(preset, Number(seed));
  await seedCheckpoint(page, forcedResult);
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'result' &&
      (snapshot.phase === 'won' || snapshot.phase === 'lost'),
    'a forced result for the same seed',
  );
  expect(state.seed).toBe(seed);

  await clickAction(page, 'retry');
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll' && snapshot.round === 1,
    'the same-seed retry',
  );
  expect(state.seed).toBe(seed);
  const replayedFirstRoll = await rollAndRead(page);
  expect(replayedFirstRoll).toBe(firstRoll);
  await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      snapshot.position === 'A' &&
      (snapshot.phase === 'choice' ||
        snapshot.actions.some((action) => action.id === 'go:H1' && action.enabled)),
    'the A choice after retry',
  );

  await clickAction(page, 'go:H1');
  state = await finishRound(page, 'land');
  expect(state.screen).toBe('game');
  expect(state.round).toBe(2);
  const secondRollHarbor = await rollAndRead(page);
  expect(secondRollHarbor).toBe(secondRollLand);
});

test('事件只在最后停住时抽一次，刷新不重复发放', async ({ page }) => {
  const checkpoint = await l2EventStop();
  await seedCheckpoint(page, checkpoint);

  let state = await waitForSnapshot(
    page,
    (snapshot) =>
      (snapshot.position === 'L2' && snapshot.phase === 'event') ||
      (snapshot.position === 'L1' &&
        snapshot.actions.some((action) => action.id === 'go:L2' && action.enabled)),
    'the stop at the L2 supply station',
    30_000,
  );
  if (state.position === 'L1') await clickAction(page, 'go:L2');
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'L2' && snapshot.phase === 'event',
    'the L2 event',
    30_000,
  );
  const suppliesAtEvent = state.supplies;
  expect(actionById(state, 'ack')?.enabled).toBe(true);

  state = await reloadAndResume(page);
  state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'L2' && snapshot.phase === 'event',
    'the same event after refresh',
    30_000,
  );
  expect(state.supplies).toBe(suppliesAtEvent);

  await clickAction(page, 'ack');
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'result' ||
      (snapshot.phase === 'roll' && snapshot.round === checkpoint.state.round + 1),
    'the round after acknowledging the event',
    30_000,
  );
  const suppliesAfterAck = state.supplies;
  expect(suppliesAfterAck).toBeGreaterThanOrEqual(0);
  expect(suppliesAfterAck).toBeLessThanOrEqual(suppliesAtEvent + 2);

  state = await reloadAndResume(page);
  expect(state.supplies).toBe(suppliesAfterAck);
  if (state.screen === 'game') {
    expect(state.phase).toBe('roll');
    expect(state.round).toBe(checkpoint.state.round + 1);
  }
});

test('路过 L2/L3 不抽事件，只有骰点耗尽才结算落点', async ({ page }) => {
  const checkpoint = await l2PassThrough();
  await seedCheckpoint(page, checkpoint);
  const state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      snapshot.position === 'L4' &&
      (snapshot.phase === 'roll' || snapshot.screen === 'result'),
    'the pass through L2 and L3 to L4',
    30_000,
  );
  expect(state.screen).toBe('game');
  expect(state.phase).toBe('roll');
  expect(state.round).toBe(checkpoint.state.round + 1);
  expect(state.supplies).toBe(checkpoint.state.supplies);
  expect(actionById(state, 'ack')?.enabled).not.toBe(true);
});

test('三个航图的船期：当轮在码头，下一轮离开', async ({ page }) => {
  test.setTimeout(180_000);
  const cases: Array<{ preset: PresetId; ferryRound: number }> = [
    { preset: 'morning', ferryRound: 2 },
    { preset: 'evening', ferryRound: 3 },
    { preset: 'fog', ferryRound: 4 },
  ];
  for (const item of cases) {
    const docked = await dockInFerryRound(item.preset, item.ferryRound);
    await seedCheckpoint(page, docked);
    let state: CanvasState = await waitForSnapshot(
      page,
      (snapshot) => snapshot.position === 'P' && snapshot.phase === 'choice',
      `${item.preset} dock in its ferry round`,
    );
    state = await waitForAction(page, 'ferry');
    expect(state.ferryRound).toBe(item.ferryRound);
    expect(state.round).toBe(item.ferryRound);
    expect(actionById(state, 'ferry')?.enabled).toBe(true);
    expect(actionById(state, 'go:L4')?.enabled).toBe(true);

    const departed = await dockAfterFerryRound(item.preset, item.ferryRound);
    await seedCheckpoint(page, departed);
    state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.position === 'P' && snapshot.phase === 'choice',
      `${item.preset} dock after the ferry round`,
    );
    state = await waitForAction(page, 'ferry', { enabled: false });
    expect(state.ferryRound).toBe(item.ferryRound);
    expect(state.round).toBe(item.ferryRound + 1);
    expect(actionById(state, 'ferry')?.enabled).not.toBe(true);
    expect(actionById(state, 'go:L4')?.enabled).toBe(true);
  }
});

test('画布动作矩形与状态标记在多轮游戏中保持可解析', async ({ page }) => {
  const menu = await gotoMenu(page);
  for (const action of menu.actions) {
    expect(typeof action.id).toBe('string');
    expect(typeof action.label).toBe('string');
    expect(typeof action.enabled).toBe('boolean');
    expectActionRectInsideCanvas(menu, action);
  }
  await clickAction(page, 'start');
  const state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
    'the game state',
  );
  expect(state.canvasCount).toBe(1);
  expect(state.documentWidth).toBeLessThanOrEqual(state.viewportWidth + 1);
  expect(state.offline).toMatch(/^(ready|preparing|unavailable)$/);
});

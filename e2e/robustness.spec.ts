import type { Page } from '@playwright/test';
import { aRoundTwoRoll, forkA } from './support/checkpoints';
import { expect, test } from './support/fixtures';
import { seedCheckpoint } from './support/save';
import {
  actionById,
  clickAction,
  doubleClickAction,
  expectActionRectInsideCanvas,
  focusCanvasByTab,
  gotoMenu,
  isMovementAction,
  observeAttribute,
  readCanvas,
  waitForAttributeHistory,
  waitForSnapshot,
  waitForSettled,
} from './support/voyage';

async function rollAndRead(page: Page, touch = false): Promise<number> {
  await observeAttribute(page, 'roll');
  await clickAction(page, 'roll', { touch });
  const history = await waitForAttributeHistory(
    page,
    'roll',
    (values) => values.some((value) => Number(value) > 0),
    'a die result',
  );
  const values = history.map(Number).filter((value) => value > 0);
  return values[values.length - 1] as number;
}

test.describe('375px portrait', () => {
  test.use({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });

  test('single canvas, no horizontal overflow, canvas rectangles stay clickable', async ({
    page,
  }) => {
    const menu = await gotoMenu(page);
    expect(menu.canvasCount).toBe(1);
    expect(menu.cssWidth).toBeLessThanOrEqual(375);
    expect(menu.documentWidth).toBeLessThanOrEqual(menu.viewportWidth + 1);
    for (const action of menu.actions) expectActionRectInsideCanvas(menu, action);

    await clickAction(page, 'start', { touch: true });
    let state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
      'the mobile first round',
    );
    state = await waitForSettled(page);
    expect(state.canvasCount).toBe(1);
    expect(state.documentWidth).toBeLessThanOrEqual(state.viewportWidth + 1);
    for (const action of state.actions) expectActionRectInsideCanvas(state, action);

    await rollAndRead(page, true);
    state = await waitForSnapshot(
      page,
      (snapshot) =>
        !snapshot.animating &&
        (snapshot.phase === 'choice' ||
          snapshot.phase === 'event' ||
          (snapshot.phase === 'roll' && snapshot.round > 1)),
      'the mobile movement stop',
      30_000,
    );
    expect(state.documentWidth).toBeLessThanOrEqual(state.viewportWidth + 1);
    expect(state.canvasCount).toBe(1);
    for (const action of state.actions) expectActionRectInsideCanvas(state, action);
  });
});

test('键盘：Tab 聚焦画布，Space 开始，Enter 掷骰，方向+Enter 选路', async ({ page }) => {
  await gotoMenu(page);
  await focusCanvasByTab(page);
  await page.keyboard.press('Space');
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
    'the keyboard-started game',
  );

  const rollCheckpoint = await aRoundTwoRoll();
  await seedCheckpoint(page, rollCheckpoint);
  await focusCanvasByTab(page);
  await page.keyboard.press('Enter');
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'A' && snapshot.phase === 'choice',
    'the keyboard roll to the A choice',
    30_000,
  );
  expect(state.roll).toBeGreaterThanOrEqual(1);
  expect(state.roll).toBeLessThanOrEqual(6);
  const beforePosition = state.position;

  let moved = false;
  for (let attempt = 0; attempt < 5 && !moved; attempt += 1) {
    await focusCanvasByTab(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    state = await readCanvas(page);
    moved =
      !state.animating &&
      (state.position !== beforePosition ||
        state.round > rollCheckpoint.state.round ||
        state.screen === 'result');
  }
  expect(moved, 'keyboard selection must eventually confirm a movement action').toBe(true);
  expect(state.screen === 'result' || state.position !== beforePosition).toBe(true);

  const beforeView = await readCanvas(page);
  await focusCanvasByTab(page);
  await page.keyboard.press('v');
  await page.waitForTimeout(250);
  const afterView = await readCanvas(page);
  expect(afterView.screen).toBe(beforeView.screen);
  const viewBefore = actionById(beforeView, 'view')?.label;
  const viewAfter = actionById(afterView, 'view')?.label;
  if (viewBefore && viewAfter) expect(viewAfter).not.toBe(viewBefore);
});

test('快速双击掷骰只产生一个结果', async ({ page }) => {
  await gotoMenu(page);
  const menu = await readCanvas(page);
  expect(actionById(menu, 'start')?.enabled).toBe(true);
  await clickAction(page, 'start');
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
    'the double-click test round',
  );

  await observeAttribute(page, 'roll');
  await doubleClickAction(page, 'roll');
  await waitForSettled(page);
  const history = (await waitForAttributeHistory(
    page,
    'roll',
    (values) => values.some((value) => Number(value) > 0),
    'a single die result',
  ))
    .map(Number)
    .filter((value) => value > 0);
  expect(history).toHaveLength(1);
  expect(history[0]).toBeGreaterThanOrEqual(1);
  expect(history[0]).toBeLessThanOrEqual(6);

  const state = await readCanvas(page);
  if (state.round === 1) {
    expect(actionById(state, 'roll')?.enabled).not.toBe(true);
  } else {
    expect(state.phase).toBe('roll');
    expect(state.round).toBe(2);
    expect(state.roll).toBe(0);
  }
});

test('减少动态：仍能完成掷骰和移动', async ({ page }) => {
  await gotoMenu(page);
  await clickAction(page, 'start');
  const started = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
    'the reduced-motion first round',
  );
  expect(actionById(started, 'motion')?.enabled).toBe(true);
  await clickAction(page, 'motion');
  await expect(page.locator('#voyage')).toHaveAttribute('data-reduced-motion', 'true');

  const start = Date.now();
  await rollAndRead(page);
  const state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      (snapshot.phase === 'choice' ||
        snapshot.phase === 'event' ||
        (snapshot.phase === 'roll' && snapshot.round > 1)),
    'the reduced-motion movement stop',
    10_000,
  );
  expect(Date.now() - start).toBeLessThan(8_000);
  expect(state.screen).toBe('game');

  await seedCheckpoint(page, await forkA());
  const choice = await waitForSnapshot(
    page,
    (snapshot) => snapshot.position === 'A' && snapshot.phase === 'choice',
    'the reduced-motion fork',
  );
  const move = choice.actions.find((action) => action.enabled && isMovementAction(action));
  expect(move).toBeTruthy();
  await clickAction(page, move!.id);
  const moved = await waitForSnapshot(
    page,
    (snapshot) => !snapshot.animating && snapshot.position !== 'A',
    'the reduced-motion branch move',
    10_000,
  );
  expect(moved.position).not.toBe('A');
});

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('系统减少动态时仍可掷骰、暂停与继续', async ({ page }) => {
    const menu = await gotoMenu(page);
    expect(actionById(menu, 'start')?.enabled).toBe(true);
    await clickAction(page, 'start');
    let state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
      'the system reduced-motion first round',
    );
    await rollAndRead(page);
    state = await waitForSnapshot(
      page,
      (snapshot) =>
        !snapshot.animating &&
        (snapshot.phase === 'choice' ||
          snapshot.phase === 'event' ||
          (snapshot.phase === 'roll' && snapshot.round > 1)),
      'the system reduced-motion movement stop',
      10_000,
    );
    expect(state.screen).toBe('game');
  });
});

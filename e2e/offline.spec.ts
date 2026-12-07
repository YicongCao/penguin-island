import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { actionById, clickAction, gotoMenu, observeAttribute, waitForAttributeHistory, waitForSnapshot, type CanvasState } from './support/voyage';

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

async function resumeIfNeeded(page: Page): Promise<CanvasState> {
  let state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'menu' || snapshot.screen === 'game' || snapshot.screen === 'result',
    'the offline boot',
    30_000,
  );
  if (state.screen === 'menu') {
    expect(actionById(state, 'continue')?.enabled).toBe(true);
    await clickAction(page, 'continue');
    state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.screen === 'game' || snapshot.screen === 'result',
      'the offline restore',
      20_000,
    );
  }
  return state;
}

test('生产离线：首次完整加载后刷新和新标签恢复', async ({ page, context }) => {
  test.setTimeout(180_000);
  const menu = await gotoMenu(page);
  expect(menu.screen).toBe('menu');
  const boot = await waitForSnapshot(
    page,
    (snapshot) => snapshot.offline === 'ready',
    'the production offline cache to become ready',
    45_000,
  );
  expect(boot.offline).toBe('ready');

  await clickAction(page, 'start');
  let state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' && snapshot.phase === 'roll',
    'the online game before going offline',
  );
  await rollAndRead(page);
  state = await waitForSnapshot(
    page,
    (snapshot) =>
      !snapshot.animating &&
      (snapshot.phase === 'choice' ||
        snapshot.phase === 'event' ||
        (snapshot.phase === 'roll' && snapshot.round > 1)),
    'the saved state before going offline',
    30_000,
  );
  const expected = {
    seed: state.seed,
    round: state.round,
    position: state.position,
    supplies: state.supplies,
  };

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    state = await resumeIfNeeded(page);
    expect(state.seed).toBe(expected.seed);
    expect(state.round).toBe(expected.round);
    expect(state.position).toBe(expected.position);
    expect(state.supplies).toBe(expected.supplies);
    expect(state.offline).not.toBe('unavailable');

    const newPage = await context.newPage();
    try {
      await newPage.goto('/', { waitUntil: 'domcontentloaded' });
      const newState = await resumeIfNeeded(newPage);
      expect(newState.seed).toBe(expected.seed);
      expect(newState.round).toBe(expected.round);
      expect(newState.position).toBe(expected.position);
      expect(newState.supplies).toBe(expected.supplies);
    } finally {
      await newPage.close();
    }
  } finally {
    await context.setOffline(false);
  }
});

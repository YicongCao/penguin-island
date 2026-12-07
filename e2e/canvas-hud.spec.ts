import { expect, test } from '@playwright/test';
import { clickAction, gotoMenu, readCanvas, waitForAction, waitForSnapshot } from './support/voyage';

test.use({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });

test('the visible Canvas HUD updates when starting a voyage', async ({ page }) => {
  await gotoMenu(page);
  // With reduced motion and the pawn still on S, the lower ocean backdrop is static.
  const clip = { x: 416, y: 532, width: 448, height: 170 };
  const menu = await page.screenshot({ clip });
  await clickAction(page, 'start');
  await waitForSnapshot(page, (state) => state.screen === 'game' && state.position === 'S'
    && state.actions.some((action) => action.id === 'roll' && action.enabled), 'the first roll button');
  const firstRound = await page.screenshot({ clip });

  expect(firstRound.equals(menu), 'the drawn menu should be replaced by the roll controls').toBe(false);
});

test('a delayed frame still shows the die result before moving the pawn', async ({ page }) => {
  const start = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({ time: start });
  await gotoMenu(page);
  await clickAction(page, 'start');
  await waitForAction(page, 'roll');
  await page.clock.pauseAt(new Date(start.getTime() + 60_000));
  await clickAction(page, 'roll', { settle: false, pauseAfterMs: 0 });
  await page.clock.fastForward(1_000);

  const settledDie = await readCanvas(page);
  expect(settledDie.position).toBe('S');
  expect(settledDie.animating).toBe(true);
  expect(settledDie.roll).toBeGreaterThanOrEqual(1);
  expect(settledDie.roll).toBeLessThanOrEqual(6);

  await page.clock.fastForward(400);
  expect((await readCanvas(page)).position).toBe('A');
});

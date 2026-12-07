import { expect, test } from '@playwright/test';
import { clickAction, gotoMenu, waitForSnapshot } from './support/voyage';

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

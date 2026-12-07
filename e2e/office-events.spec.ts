import { expect, test } from './support/fixtures';
import { checkpoint, LAND_POLICY, loadRules } from './support/replay';
import { readSavedGameState, reloadAndResume, seedCheckpoint } from './support/save';
import { clickAction, expectActionRectInsideCanvas, gotoMenu, waitForAction } from './support/voyage';
import { isOfficeEvent } from '../src/game/events';

const firstLanding = async () => {
  const rules = await loadRules();
  return checkpoint('first-office-reward', 'morning', (state) => {
    if (state.position !== 'S' || state.phase !== 'roll') return false;
    const rolled = rules.dispatch(state, 'roll')!.state;
    if (rolled.rolled !== 1) return false;
    const landing = rules.dispatch(rolled, 'go:A')!.state;
    return isOfficeEvent(landing.pending) && landing.pending?.supplyDelta === 1;
  }, LAND_POLICY, { ruleset: 'office' });
};

test.describe('375px touch', () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });

  test('普通格短卡在画布内，刷新后自动继续且不重复发物资', async ({ page }, testInfo) => {
    await page.clock.install();
    await gotoMenu(page);
    await seedCheckpoint(page, await firstLanding());
    await clickAction(page, 'roll', { touch: true });
    let state = await waitForAction(page, 'ack');
    expect(state.position).toBe('A');
    expect(state.phase).toBe('event');
    expect(state.supplies).toBe(4);
    const event = await readSavedGameState(page);
    expect(event?.log.filter(({ kind }) => kind === 'office')).toHaveLength(1);
    expect(state.canvasCount).toBe(1);
    expect(state.documentWidth).toBeLessThanOrEqual(state.viewportWidth + 1);
    for (const action of state.actions) expectActionRectInsideCanvas(state, action);
    await expect(page.getByRole('status')).toContainText(event!.pending!.text);
    const clip = { x: 14, y: 642, width: 347, height: 143 };
    const card = await page.screenshot({ clip, path: testInfo.outputPath('office-card.png') });

    state = await reloadAndResume(page);
    expect(state.phase).toBe('event');
    expect(state.supplies).toBe(4);
    expect(await readSavedGameState(page)).toEqual(event);
    await page.clock.fastForward(6_500);
    state = await waitForAction(page, 'roll');
    expect(state.phase).toBe('roll');
    expect(state.round).toBe(2);
    expect(state.supplies).toBe(4);
    expect((await page.screenshot({ clip })).equals(card)).toBe(false);
    expect((await readSavedGameState(page))?.log.filter(({ kind }) => kind === 'office')).toHaveLength(1);
  });
});

test('键盘操作时短卡不会自动消失，可用回车继续', async ({ page }) => {
  await page.clock.install();
  await gotoMenu(page);
  await seedCheckpoint(page, await firstLanding());
  await waitForAction(page, 'roll');
  await page.getByRole('application', { name: '企鹅岛棋盘' }).focus();
  await page.keyboard.press('Enter');
  const event = await waitForAction(page, 'ack');
  await page.clock.fastForward(9_000);
  expect((await waitForAction(page, 'ack')).phase).toBe('event');
  await page.keyboard.press('Enter');
  const next = await waitForAction(page, 'roll');
  expect(next.round).toBe(2);
  expect(next.supplies).toBe(event.supplies);
});

import { expect, type Page } from '@playwright/test';

export const CANVAS_SELECTOR = 'canvas#voyage';
export const STORAGE_KEY = 'penguin-island.three-v1';

export type ScreenName = 'menu' | 'game' | 'result' | 'unsupported';
export type PhaseName = 'roll' | 'move' | 'choice' | 'event' | 'won' | 'lost';

export interface CanvasAction {
  id: string;
  label: string;
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasState {
  screen: ScreenName | '';
  phase: PhaseName | '';
  animating: boolean;
  round: number;
  position: string;
  roll: number;
  supplies: number;
  remaining: number;
  ferryRound: number;
  seed: string;
  offline: string;
  actions: CanvasAction[];
  cssWidth: number;
  cssHeight: number;
  canvasCount: number;
  viewportWidth: number;
  documentWidth: number;
}

export async function readCanvas(page: Page): Promise<CanvasState> {
  const canvas = page.locator(CANVAS_SELECTOR);
  const count = await canvas.count();
  if (count !== 1) {
    throw new Error(`Expected exactly one ${CANVAS_SELECTOR}, found ${count}`);
  }
  return canvas.evaluate((element) => {
    const node = element as HTMLCanvasElement;
    const data = node.dataset;
    const rawActions = data.actions;
    let actions: CanvasAction[] = [];
    if (rawActions) {
      const parsed: unknown = JSON.parse(rawActions);
      if (!Array.isArray(parsed)) {
        throw new Error('canvas.dataset.actions is not a JSON array');
      }
      actions = parsed as CanvasAction[];
    }
    const rect = node.getBoundingClientRect();
    return {
      screen: (data.screen ?? '') as CanvasState['screen'],
      phase: (data.phase ?? '') as CanvasState['phase'],
      animating: data.animating === 'true',
      round: Number.parseInt(data.round ?? '0', 10) || 0,
      position: data.position ?? '',
      roll: Number.parseInt(data.roll ?? '0', 10) || 0,
      supplies: Number.parseInt(data.supplies ?? '0', 10) || 0,
      remaining: Number.parseInt(data.remaining ?? '0', 10) || 0,
      ferryRound: Number.parseInt(data.ferryRound ?? '0', 10) || 0,
      seed: data.seed ?? '',
      offline: data.offline ?? '',
      actions,
      cssWidth: rect.width,
      cssHeight: rect.height,
      canvasCount: document.querySelectorAll('canvas').length,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
}

export async function waitForSnapshot(
  page: Page,
  predicate: (state: CanvasState) => boolean,
  description: string,
  timeout = 20_000,
): Promise<CanvasState> {
  const deadline = Date.now() + timeout;
  let last: CanvasState | undefined;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      last = await readCanvas(page);
      if (predicate(last)) return last;
    } catch (error) {
      lastError = error;
    }
    await page.waitForTimeout(60);
  }
  const detail = last
    ? JSON.stringify({
        screen: last.screen,
        phase: last.phase,
        animating: last.animating,
        round: last.round,
        position: last.position,
        roll: last.roll,
        supplies: last.supplies,
        remaining: last.remaining,
        seed: last.seed,
        actions: last.actions.map((action) => ({
          id: action.id,
          enabled: action.enabled,
        })),
      })
    : String(lastError);
  throw new Error(`Timed out waiting for ${description}. Last state: ${detail}`);
}

export async function gotoMenu(page: Page): Promise<CanvasState> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const state = await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'menu' || snapshot.screen === 'game',
    'the canvas to boot',
    30_000,
  );
  if (state.screen === 'game') return state;
  return waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'menu' && snapshot.actions.length > 0,
    'menu actions',
    20_000,
  );
}

export function actionById(state: CanvasState, id: string): CanvasAction | undefined {
  return state.actions.find((action) => action.id === id);
}

export function enabledActions(state: CanvasState): CanvasAction[] {
  return state.actions.filter((action) => action.enabled);
}

export function isMovementAction(action: CanvasAction): boolean {
  return action.id.startsWith('go:') || action.id === 'ferry' || action.id === 'air';
}

const AUXILIARY_ACTION_IDS = new Set(['view', 'motion', 'skip']);

export async function waitForSettled(page: Page, timeout = 20_000): Promise<CanvasState> {
  return waitForSnapshot(
    page,
    (state) =>
      state.screen === 'unsupported' ||
      (!state.animating &&
        state.actions.some(
          (action) => action.enabled && !AUXILIARY_ACTION_IDS.has(action.id),
        )),
    'the canvas animation to settle',
    timeout,
  );
}

export async function waitForAction(
  page: Page,
  id: string,
  options: { enabled?: boolean; timeout?: number } = {},
): Promise<CanvasState> {
  const enabled = options.enabled ?? true;
  return waitForSnapshot(
    page,
    (state) => {
      const action = actionById(state, id);
      return action !== undefined && action.enabled === enabled;
    },
    enabled ? `action ${id} to be enabled` : `action ${id} to be present and disabled`,
    options.timeout ?? 20_000,
  );
}

export async function canvasBox(page: Page) {
  const canvas = page.locator(CANVAS_SELECTOR);
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas#voyage has no layout box');
  return box;
}

export async function actionPoint(
  page: Page,
  action: CanvasAction,
): Promise<{ x: number; y: number; box: Awaited<ReturnType<typeof canvasBox>> }> {
  const box = await canvasBox(page);
  const centerX = box.x + action.x + action.width / 2;
  const centerY = box.y + action.y + action.height / 2;
  if (!(action.width > 0 && action.height > 0)) {
    throw new Error(`Action ${action.id} has an empty hit rectangle`);
  }
  if (
    action.x < -0.5 ||
    action.y < -0.5 ||
    action.x + action.width > box.width + 0.5 ||
    action.y + action.height > box.height + 0.5
  ) {
    throw new Error(
      `Action ${action.id} rectangle ${JSON.stringify(action)} is outside the ${box.width}x${box.height} canvas`,
    );
  }
  return { x: centerX, y: centerY, box };
}

export async function clickAction(
  page: Page,
  id: string,
  options: { settle?: boolean; pauseAfterMs?: number; touch?: boolean; timeout?: number } = {},
): Promise<void> {
  if (options.settle !== false) await waitForSettled(page);
  const state = await waitForAction(page, id, { timeout: options.timeout });
  const action = actionById(state, id);
  if (!action) {
    throw new Error(
      `Action ${id} disappeared while waiting; available: ${state.actions
        .map((candidate) => `${candidate.id}:${candidate.enabled ? 'on' : 'off'}`)
        .join(', ')}`,
    );
  }
  expect(action.enabled, `action ${id} should be enabled`).toBe(true);
  const point = await actionPoint(page, action);
  if (options.touch) {
    await page.touchscreen.tap(point.x, point.y);
  } else {
    await page.mouse.click(point.x, point.y);
  }
  await page.waitForTimeout(options.pauseAfterMs ?? 40);
}

export async function doubleClickAction(page: Page, id: string): Promise<void> {
  await waitForSettled(page);
  const state = await waitForAction(page, id);
  const action = actionById(state, id);
  if (!action) throw new Error(`Action ${id} is absent`);
  expect(action.enabled, `action ${id} should be enabled`).toBe(true);
  const point = await actionPoint(page, action);
  await page.mouse.dblclick(point.x, point.y);
  await page.waitForTimeout(60);
}

export async function focusCanvasByTab(page: Page): Promise<void> {
  for (let index = 0; index < 12; index += 1) {
    const active = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element) return null;
      return {
        tag: element.tagName,
        id: element.id,
        text: (element.textContent ?? '').trim().slice(0, 40),
      };
    });
    if (active?.tag === 'CANVAS' && active.id === 'voyage') return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab did not focus canvas#voyage');
}

export async function observeAttribute(
  page: Page,
  attribute: 'roll' | 'position' | 'seed' | 'phase',
): Promise<void> {
  await page.evaluate((name) => {
    const canvas = document.querySelector('canvas#voyage');
    if (!canvas) throw new Error('canvas#voyage is absent');
    const holder = window as typeof window & {
      __voyageHistory?: Record<string, { values: string[]; observer: MutationObserver }>;
    };
    holder.__voyageHistory ??= {};
    const values: string[] = [];
    const record = () => {
      const value = canvas.getAttribute(`data-${name}`) ?? '';
      if (values.at(-1) !== value) values.push(value);
    };
    const observer = new MutationObserver(record);
    observer.observe(canvas, {
      attributes: true,
      attributeFilter: [`data-${name}`],
    });
    holder.__voyageHistory[name] = { values, observer };
    record();
  }, attribute);
}

export async function attributeHistory(
  page: Page,
  attribute: 'roll' | 'position' | 'seed' | 'phase',
): Promise<string[]> {
  return page.evaluate((name) => {
    const holder = window as typeof window & {
      __voyageHistory?: Record<string, { values: string[] }>;
    };
    return holder.__voyageHistory?.[name]?.values ?? [];
  }, attribute);
}

export async function waitForAttributeHistory(
  page: Page,
  attribute: 'roll' | 'position' | 'seed' | 'phase',
  predicate: (values: string[]) => boolean,
  description: string,
  timeout = 20_000,
): Promise<string[]> {
  const deadline = Date.now() + timeout;
  let last: string[] = [];
  while (Date.now() < deadline) {
    last = await attributeHistory(page, attribute);
    if (predicate(last)) return last;
    await page.waitForTimeout(50);
  }
  throw new Error(
    `Timed out waiting for ${description}; ${attribute} history was ${JSON.stringify(last)}`,
  );
}

export function assertNoMovementEnabled(state: CanvasState): void {
  const enabled = enabledActions(state);
  expect(
    enabled.filter(isMovementAction).map((action) => action.id),
    'no movement action may be enabled before a manual roll',
  ).toEqual([]);
  expect(enabled.some((action) => action.id === 'ack')).toBe(false);
}

export function findActionByPrefix(state: CanvasState, prefix: string): CanvasAction | undefined {
  return state.actions.find((action) => action.id.startsWith(prefix));
}

export type RouteStrategy = 'land' | 'harbor' | 'air' | 'first';

export function chooseRouteAction(
  state: CanvasState,
  strategy: RouteStrategy = 'land',
): CanvasAction | undefined {
  const moves = enabledActions(state).filter(isMovementAction);
  if (moves.length === 0) return undefined;
  const byId = (id: string) => moves.find((action) => action.id === id);

  if (strategy === 'harbor' && state.position === 'P') {
    return byId('ferry') ?? byId('go:L4') ?? moves[0];
  }
  if (strategy === 'air' && state.position === 'X') {
    return byId('air') ?? byId('go:C2') ?? moves[0];
  }

  if (state.position === 'A') return byId('go:L1') ?? byId('go:H1') ?? moves[0];
  if (state.position === 'P') return byId('go:L4') ?? byId('ferry') ?? moves[0];
  if (state.position === 'J') {
    if (strategy === 'air') return byId('go:X') ?? byId('go:C1') ?? moves[0];
    return byId('go:C1') ?? byId('go:X') ?? moves[0];
  }
  if (state.position === 'X') return byId('go:C2') ?? byId('air') ?? moves[0];
  return moves[0];
}

export async function finishRound(
  page: Page,
  strategy: RouteStrategy = 'land',
): Promise<CanvasState> {
  for (let step = 0; step < 100; step += 1) {
    const state = await readCanvas(page);
    if (state.screen === 'result' || state.phase === 'won' || state.phase === 'lost') {
      return state;
    }
    if (state.phase === 'roll') return state;
    if (state.animating) {
      await waitForSettled(page);
      continue;
    }
    if (state.phase === 'move' && !enabledActions(state).some(isMovementAction)) {
      await waitForSettled(page);
      continue;
    }
    if (state.phase === 'event') {
      await clickAction(page, 'ack');
      continue;
    }
    const move = chooseRouteAction(state, strategy);
    if (!move) {
      await page.waitForTimeout(80);
      continue;
    }
    await clickAction(page, move.id);
  }
  throw new Error('Round did not reach the next roll or a result');
}

export async function playToResult(page: Page): Promise<CanvasState> {
  await waitForSnapshot(
    page,
    (snapshot) => snapshot.screen === 'game' || snapshot.screen === 'result',
    'the game after starting',
    30_000,
  );
  for (let step = 0; step < 120; step += 1) {
    const state = await readCanvas(page);
    if (state.screen === 'result' || state.phase === 'won' || state.phase === 'lost') {
      return state;
    }
    if (state.animating) {
      await waitForSettled(page);
      continue;
    }
    if (state.phase === 'move' && !enabledActions(state).some(isMovementAction)) {
      await waitForSettled(page);
      continue;
    }
    if (state.phase === 'event') {
      await clickAction(page, 'ack');
      continue;
    }
    if (state.phase === 'roll') {
      const previousRound = state.round;
      await clickAction(page, 'roll');
      await waitForSnapshot(
        page,
        (snapshot) =>
          snapshot.round !== previousRound ||
          snapshot.roll > 0 ||
          snapshot.animating ||
          snapshot.phase !== 'roll',
        'a manual roll to start',
      );
      continue;
    }
    const move = chooseRouteAction(state, 'land');
    if (!move) {
      await page.waitForTimeout(80);
      continue;
    }
    await clickAction(page, move.id);
  }
  throw new Error('Game did not reach a result');
}

export function expectActionRectInsideCanvas(state: CanvasState, action: CanvasAction): void {
  expect(Number.isFinite(action.x + action.y + action.width + action.height)).toBe(true);
  expect(action.x).toBeGreaterThanOrEqual(0);
  expect(action.y).toBeGreaterThanOrEqual(0);
  expect(action.x + action.width).toBeLessThanOrEqual(state.cssWidth + 0.5);
  expect(action.y + action.height).toBeLessThanOrEqual(state.cssHeight + 0.5);
}

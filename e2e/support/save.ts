import { expect, type Page } from '@playwright/test';
import type { GameState } from '../../src/game/contracts';
import type { ReplayCheckpoint } from './replay';
import {
  CANVAS_SELECTOR,
  STORAGE_KEY,
  actionById,
  clickAction,
  gotoMenu,
  waitForSnapshot,
  waitForSettled,
  type CanvasState,
} from './voyage';

export function findStateHolder(value: unknown, depth = 0): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || depth > 3) {
    return null;
  }
  const object = value as Record<string, unknown>;
  if (typeof object.position === 'string' && 'seed' in object && 'phase' in object) {
    return object;
  }
  for (const key of ['state', 'game', 'save', 'snapshot', 'data']) {
    const found = findStateHolder(object[key], depth + 1);
    if (found) return found;
  }
  return null;
}

export async function readStorageRaw(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
}

export async function readSavedGameState(page: Page): Promise<GameState | null> {
  const raw = await readStorageRaw(page);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const holder = findStateHolder(parsed);
    return holder ? (holder as unknown as GameState) : null;
  } catch {
    return null;
  }
}

async function writeStorageValue(page: Page, value: string): Promise<void> {
  await page.evaluate(
    ([key, serialized]) => localStorage.setItem(key, serialized),
    [STORAGE_KEY, value] as const,
  );
}

async function bootAfterRestore(page: Page): Promise<CanvasState> {
  await page.locator(CANVAS_SELECTOR).waitFor({ state: 'visible', timeout: 30_000 });
  let state = await waitForSnapshot(
    page,
    (snapshot) =>
      snapshot.screen === 'menu' ||
      snapshot.screen === 'game' ||
      snapshot.screen === 'result' ||
      snapshot.screen === 'unsupported',
    'the restored canvas',
    30_000,
  );
  if (state.screen === 'unsupported') {
    throw new Error('The browser reported canvas screen=unsupported while restoring a save');
  }
  if (state.screen === 'menu') {
    const resume = actionById(state, 'continue');
    if (!resume?.enabled) {
      throw new Error(
        `Restored save showed the menu without an enabled continue action; actions: ${state.actions
          .map((action) => action.id)
          .join(', ')}`,
      );
    }
    await clickAction(page, 'continue');
    state = await waitForSnapshot(
      page,
      (snapshot) => snapshot.screen === 'game' || snapshot.screen === 'result',
      'the restored game',
      20_000,
    );
    state = await waitForSettled(page, 20_000);
  }
  return state;
}

export async function reloadAndResume(page: Page): Promise<CanvasState> {
  await page.reload({ waitUntil: 'domcontentloaded' });
  return bootAfterRestore(page);
}

/**
 * Writes a checkpoint produced by the real rules engine (createGame/dispatch/
 * serialize). The checkpoint helper already proved that restore() accepts it.
 */
export async function seedCheckpoint(
  page: Page,
  checkpoint: ReplayCheckpoint,
): Promise<CanvasState> {
  if ((await page.locator(CANVAS_SELECTOR).count()) === 0) {
    await gotoMenu(page);
  }
  await writeStorageValue(page, checkpoint.serialized);
  const restored = await reloadAndResume(page);
  expect(restored.seed, 'restored save must keep the checkpoint seed').toBe(
    String(checkpoint.state.seed),
  );
  expect(
    restored.round,
    'restore must not rewind before the checkpoint round',
  ).toBeGreaterThanOrEqual(checkpoint.state.round);
  return restored;
}

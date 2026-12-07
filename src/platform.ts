import { restore, serialize, type GameState } from './game';

export const SAVE_KEY = 'penguin-island.three-v1';
const SESSION_KEY = `${SAVE_KEY}.active`;
const MOTION_KEY = `${SAVE_KEY}.reduced`;
export type OfflineState = 'ready' | 'preparing' | 'unavailable';

export function readSession() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const saved = raw ? restore(raw) : null;
    let active = false;
    try { active = Boolean(saved && sessionStorage.getItem(SESSION_KEY)); } catch { /* The menu can still resume. */ }
    return { saved, active, notice: raw && !saved ? '存档无法读取，可开始新远征。' : '' };
  } catch { return { saved: null, active: false, notice: '浏览器不允许本机存档。' }; }
}

export function saveProgress(state: GameState) {
  try {
    localStorage.setItem(SAVE_KEY, serialize(state));
    try { sessionStorage.setItem(SESSION_KEY, 'yes'); } catch { /* Recovery is available from the menu. */ }
    return '';
  } catch { return '无法写入本机存档，刷新可能丢失进度。'; }
}

export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function motionPreference(change: () => void) {
  const query = matchMedia('(prefers-reduced-motion: reduce)');
  let manual = false;
  try { manual = localStorage.getItem(MOTION_KEY) === 'yes'; } catch { /* No saved preference. */ }
  query.addEventListener('change', change);
  return {
    get reduced() { return query.matches || manual; },
    get system() { return query.matches; },
    toggle() {
      if (query.matches) return;
      manual = !manual;
      try { localStorage.setItem(MOTION_KEY, manual ? 'yes' : 'no'); } catch { /* In-memory preference still applies. */ }
      change();
    },
    dispose() { query.removeEventListener('change', change); },
  };
}

export function prepareOffline(status: (state: OfflineState) => void) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    status('unavailable');
    return () => {};
  }
  const worker = navigator.serviceWorker;
  let disposed = false;
  let unwatch = () => {};
  const ready = () => { if (!disposed && worker.controller) status('ready'); };
  const unavailable = () => { if (!disposed && !worker.controller) status('unavailable'); };
  if (!worker.controller) status('preparing');
  ready();
  worker.addEventListener('controllerchange', ready);
  worker.register(new URL('sw.js', document.baseURI)).then((registration) => {
    const installing = registration.installing;
    if (!installing || disposed) return;
    const watch = () => {
      if (installing.state === 'redundant') unavailable();
      if (installing.state === 'redundant' || installing.state === 'activated') unwatch();
    };
    unwatch = () => installing.removeEventListener('statechange', watch);
    installing.addEventListener('statechange', watch);
    watch();
  }, unavailable);
  return () => { disposed = true; unwatch(); worker.removeEventListener('controllerchange', ready); };
}

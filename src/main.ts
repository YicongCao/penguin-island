import './style.css';
import { choices, createGame, dispatch, NAMES, PRESETS, type GameAction, type GameState, type Preset, type PresetId } from './game';
import { isOfficeEvent } from './game/events';
import { createStage } from './scene';
import type { Frame, Shot, Stage } from './scene/contracts';
import { Hud, summarizeRoute, type Hit, type Screen, type UiAction, type UiPhase } from './hud';
import { motionPreference, prepareOffline, randomSeed, readSession, saveProgress, type OfflineState } from './platform';

const root = document.querySelector<HTMLElement>('#game')!;
const BUTTON_GUARD_MS = 255;
const CHOICE_STILL_MS = 90;
const CHOICE_DRIFT_PX = 2;
const DURATION = { dice: 690, walk: 315, ferry: 960, air: 930 };
const DICE_REVEAL = .78;
const DICE_READ_MS = 180;
const REDUCED_DICE_READ_MS = 300;
const OFFICE_EVENT_READ_MS = 6_000;
const DEFAULT_PRESET: PresetId = 'morning';

function accessibleText(className: string, text: string) {
  const element = document.createElement('p');
  element.className = className;
  element.textContent = text;
  return element;
}

function fallback(message: string) {
  const canvas = document.createElement('canvas');
  canvas.id = 'voyage'; canvas.dataset.screen = 'unsupported';
  canvas.setAttribute('aria-label', message); canvas.setAttribute('role', 'img');
  const accessible = accessibleText('sr-only', message);
  accessible.setAttribute('role', 'alert');
  root.replaceChildren(canvas, accessible);
  function paint() {
    const width = root.clientWidth, height = root.clientHeight, ratio = Math.min(devicePixelRatio, 1.5);
    canvas.width = width * ratio; canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#1c5366'; ctx.fillRect(0, 0, width, height);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe4a7'; ctx.font = '800 29px system-ui, sans-serif';
    ctx.fillText('上船！目标企鹅岛', width / 2, height / 2 - 53, width - 34);
    ctx.fillStyle = '#fff1cc'; ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(message, width / 2, height / 2 + 6, width - 34);
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('请开启浏览器的图形加速，再刷新本页。', width / 2, height / 2 + 35, width - 34);
  }
  paint(); window.addEventListener('resize', paint);
}

interface Animation {
  start: number;
  duration: number;
  travel?: Omit<NonNullable<Frame['travel']>, 'progress'>;
  value?: number;
  revealedAt?: number;
}

function launch(stage: Stage) {
  const { renderer } = stage;
  const canvas = renderer.domElement;
  canvas.id = 'voyage';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', '企鹅岛棋盘');
  canvas.setAttribute('aria-describedby', 'voyage-keys');
  canvas.setAttribute('aria-keyshortcuts', 'Enter Space ArrowLeft ArrowRight ArrowUp ArrowDown V M');
  const help = accessibleText('sr-only', '方向键选择动作，回车或空格确认。按 V 切换全图和跟随，按 M 切换动效。');
  help.id = 'voyage-keys';
  const live = accessibleText('sr-only', '');
  live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
  root.replaceChildren(canvas, help, live);
  const hud = new Hud();
  renderer.autoClear = false;
  const boot = readSession();
  let game = boot.saved ?? createGame(DEFAULT_PRESET, randomSeed());
  let active = boot.active;
  let hasSave = Boolean(boot.saved);
  let notice = boot.notice;
  let offline: OfflineState = 'preparing';
  let override: Shot | null = null;
  let shot: Shot = 'overview';
  let focus: UiAction | null = null;
  let hover: UiAction | null = null;
  let usingKeyboard = false;
  let clicks: readonly Hit[] = [];
  let pointer: { x: number; y: number; id: number; action: UiAction | null } | null = null;
  let raf = 0;
  let animation: Animation | null = null;
  let fast = false;
  let actionAfter = 0;
  let officeEventSince: number | undefined;
  const resetOfficeEventTimer = () => { officeEventSince = undefined; };
  document.addEventListener('visibilitychange', resetOfficeEventTimer);
  let choiceView: { key: string; since: number; points: ReturnType<Stage['project']>[]; ready: boolean } | null = null;
  let lastHotspots = '';
  let lastPublicState = '';
  let announcement = '';
  let closed = false;

  const motion = motionPreference(() => {
    if (motion.reduced && animation?.travel) animation = null;
    if (motion.system && focus === 'motion') focus = null;
  });
  const stopOffline = prepareOffline((status) => { offline = status; });
  const resize = () => {
    const width = root.clientWidth || innerWidth;
    const height = root.clientHeight || innerHeight;
    const pixelRatio = Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 1.6);
    stage.resize(width, height, pixelRatio);
    hud.resize(width, height, pixelRatio);
    choiceView = null;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  resize();

  function getPreset() { return PRESETS.find((item) => item.id === game.preset) ?? PRESETS[0]; }
  function getScreen(): Screen {
    if (!active) return 'menu';
    return !animation && (game.phase === 'won' || game.phase === 'lost') ? 'result' : 'game';
  }
  function announce(message: string) {
    if (announcement === message) return;
    announcement = message;
    live.textContent = message;
  }
  function persist() { notice = saveProgress(game); hasSave = true; }
  function begin(state: GameState) {
    game = state;
    animation = null;
    fast = false;
    active = true;
    override = null;
    focus = null;
    hover = null;
    persist();
  }
  function commit(action: GameAction, now: number) {
    const result = dispatch(game, action, game.version);
    if (!result) return false;
    game = result.state;
    persist();
    if (result.travel) {
      animation = { start: now, duration: motion.reduced || fast ? 62 : DURATION[result.travel.kind], travel: result.travel };
    } else if (result.rolled !== undefined) {
      animation = { start: now, duration: DURATION.dice, value: result.rolled };
    }
    focus = null;
    return true;
  }
  function activate(hit: Hit) {
    const { id, enabled } = hit;
    if (!enabled || closed) return;
    const now = performance.now();
    if (id === 'view') { override = shot === 'overview' ? 'follow' : 'overview'; return; }
    if (id === 'motion') { motion.toggle(); return; }
    if (id === 'skip' && animation) { animation = null; fast = true; return; }
    if (animation || now < actionAfter) return;
    if (id === 'start' && !active) begin(createGame(DEFAULT_PRESET, randomSeed()));
    else if (id === 'continue' && !active && hasSave) begin(game);
    else if (id === 'retry' && getScreen() === 'result') begin(createGame(game.preset, game.seed, game.ruleset));
    else if (id === 'chart' && getScreen() === 'result') {
      const index = PRESETS.findIndex((item) => item.id === game.preset);
      begin(createGame(PRESETS[(index + 1) % PRESETS.length].id, randomSeed()));
    } else if (active && (id === 'roll' || id === 'ack' || id === 'ferry' || id === 'air' || id.startsWith('go:'))) {
      if (!commit(id as GameAction, now)) return;
    } else return;
    actionAfter = now + BUTTON_GUARD_MS;
  }

  function locate(event: PointerEvent) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }
  function hitAt(x: number, y: number) {
    return [...clicks].reverse().find((hit) => x >= hit.x && x <= hit.x + hit.width && y >= hit.y && y <= hit.y + hit.height);
  }
  canvas.addEventListener('pointermove', (event) => {
    const { x, y } = locate(event);
    const hit = hitAt(x, y);
    const available = Boolean(hit?.enabled);
    hover = available ? hit!.id : null;
    canvas.style.cursor = available ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerleave', () => { hover = null; canvas.style.cursor = 'default'; });
  canvas.addEventListener('pointercancel', () => { pointer = null; });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    usingKeyboard = false;
    canvas.dataset.input = 'pointer';
    focus = null;
    const { x, y } = locate(event);
    pointer = { x, y, id: event.pointerId, action: hitAt(x, y)?.id ?? null };
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!pointer || event.pointerId !== pointer.id) return;
    const start = pointer; pointer = null;
    const { x, y } = locate(event);
    const hit = hitAt(x, y);
    if (hit && hit.id === start.action && Math.hypot(x - start.x, y - start.y) < 18) activate(hit);
  });
  const utility = new Set<UiAction>(['view', 'motion', 'skip']);
  function tabbable() {
    return clicks.filter((hit) => hit.enabled).sort((a, b) => Number(utility.has(a.id)) - Number(utility.has(b.id)));
  }
  canvas.addEventListener('focus', () => { if (!pointer) usingKeyboard = true; });
  canvas.addEventListener('blur', () => {
    usingKeyboard = false;
    focus = null;
    delete canvas.dataset.input;
  });
  canvas.addEventListener('keydown', (event) => {
    delete canvas.dataset.input;
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const actionable = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Enter', ' ', 'v', 'V', 'm', 'M'];
    if (!actionable.includes(event.key)) return;
    event.preventDefault();
    usingKeyboard = true;
    const list = tabbable();
    if (event.key.toLowerCase() === 'v' || event.key.toLowerCase() === 'm') {
      const target = list.find((hit) => hit.id === (event.key.toLowerCase() === 'v' ? 'view' : 'motion'));
      if (target && !event.repeat) activate(target);
      return;
    }
    if (event.key.startsWith('Arrow')) {
      const index = list.findIndex((hit) => hit.id === focus);
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
      const next = index < 0 ? list[0] : list[(index + delta + list.length) % list.length];
      focus = next?.id ?? null;
      if (next) announce(next.label);
    } else if (!event.repeat) {
      const selected = list.find((hit) => hit.id === focus) ?? list.find((hit) => !utility.has(hit.id));
      if (selected) activate(selected);
    }
  });

  function syncPublic(screen: Screen, phase: UiPhase, firing: boolean, preset: Preset) {
    const attrs = {
      screen, phase, animating: String(firing), round: String(game.round), position: game.position,
      roll: String(game.rolled), supplies: String(game.supplies), remaining: String(game.remaining),
      ferryRound: String(preset.ferryRound), seed: String(game.seed), offline, reducedMotion: String(motion.reduced),
      shot,
    };
    const serialized = JSON.stringify(attrs);
    if (lastPublicState !== serialized) {
      lastPublicState = serialized;
      Object.assign(canvas.dataset, attrs);
    }
    const spots = JSON.stringify(clicks);
    if (spots !== lastHotspots) { lastHotspots = spots; canvas.dataset.actions = spots; }
  }

  function choiceViewReady(options: ReturnType<typeof choices>, reduced: boolean, now: number) {
    if (reduced) return true;
    const key = `${game.seed}:${game.version}:${shot}`;
    const anchor = choiceView;
    if (anchor?.key === key && anchor.ready) return true;
    const points = options.map(({ to }) => stage.project(to));
    if (anchor?.key !== key || !points.every((point, index) => {
      const previous = anchor.points[index];
      return point.visible === previous.visible && Math.hypot(point.x - previous.x, point.y - previous.y) <= CHOICE_DRIFT_PX;
    })) {
      choiceView = { key, since: now, points, ready: false };
      return false;
    }
    anchor.ready = now - anchor.since >= CHOICE_STILL_MS;
    return anchor.ready;
  }

  function frame(now: number) {
    if (closed) return;
    if (animation) {
      const elapsed = now - animation.start;
      if (animation.value === undefined) {
        if (elapsed >= animation.duration) animation = null;
      } else if (motion.reduced || elapsed >= animation.duration * DICE_REVEAL) {
        // A slow frame can skip the roll animation, but not the readable result.
        animation.revealedAt ??= now;
        const readingTime = motion.reduced ? REDUCED_DICE_READ_MS : DICE_READ_MS;
        if (now - animation.revealedAt >= readingTime && (motion.reduced || elapsed >= animation.duration)) animation = null;
      }
    }
    if (active && !animation && !document.hidden && !usingKeyboard && hover !== 'ack' && isOfficeEvent(game.pending)) {
      officeEventSince ??= now;
      if (now - officeEventSince >= OFFICE_EVENT_READ_MS) {
        commit('ack', now);
        resetOfficeEventTimer();
      }
    } else {
      resetOfficeEventTimer();
    }
    let options = active && game.phase === 'move' ? choices(game) : [];
    if (!animation && options.length === 1 && options[0].available) {
      commit(options[0].id, now);
      options = game.phase === 'move' ? choices(game) : [];
    }
    if (!animation && (game.phase !== 'move' || options.length > 1)) fast = false;
    const screen = getScreen();
    const firing = Boolean(animation);
    const choosing = active && !firing && screen === 'game' && options.length > 1;
    shot = override ?? (screen === 'menu' || (screen === 'game' && game.round === 1 && game.position === 'S' && !animation) ? 'overview' : 'follow');
    const preset = getPreset();
    const progress = animation && !motion.reduced
      ? Math.min(1, Math.max(animation.revealedAt !== undefined ? DICE_REVEAL : 0, (now - animation.start) / animation.duration))
      : 1;
    const stageFrame: Frame = {
      now, shot, position: screen === 'menu' ? 'S' : game.position,
      highlights: choosing ? options.filter((choice) => choice.available).map((choice) => choice.to) : [],
      ferry: !active ? 'moored' : game.boarded ? 'docked' : game.round > preset.ferryRound ? 'departed' : 'moored',
      hasAir: !active || game.hasAir,
      reduced: motion.reduced || fast,
      travel: animation?.travel && !motion.reduced ? { ...animation.travel, progress } : undefined,
      dice: animation?.value !== undefined ? { value: animation.value, progress } : undefined,
      event: screen === 'game' && !firing ? game.pending : null,
    };
    stage.update(stageFrame);
    const locked = now < actionAfter;
    // Projected controls become actionable after the camera is still enough to hit them reliably.
    const phase: UiPhase = choosing && choiceViewReady(options, stageFrame.reduced, now) && !locked ? 'choice'
      : firing ? 'move' : game.phase;
    clicks = hud.draw({
      game, preset, screen, phase, shot, hasSave,
      showingRoll: animation?.revealedAt !== undefined ? animation.value ?? null : null,
      rolling: animation?.value !== undefined, moving: firing, locked, canSkip: firing && !fast,
      reduced: motion.reduced, systemReduced: motion.system, offline, notice,
      options: phase === 'choice' ? options : [], focus: usingKeyboard ? focus : null, hover,
    }, stage);
    if (usingKeyboard && !clicks.some((hit) => hit.enabled && hit.id === focus)) {
      focus = tabbable().find((hit) => !utility.has(hit.id))?.id ?? null;
    }
    syncPublic(screen, phase, firing, preset);
    if (!firing) syncSpeech(screen, phase, preset, options);
    renderer.clear();
    renderer.render(stage.scene, stage.camera);
    renderer.clearDepth();
    renderer.render(hud.scene, hud.camera);
    raf = requestAnimationFrame(frame);
  }

  let spokenKey = '';
  function syncSpeech(screen: Screen, phase: UiPhase, preset: Preset, options: ReturnType<typeof choices>) {
    const key = `${screen}:${game.seed}:${game.version}:${phase}`;
    if (key === spokenKey) return;
    spokenKey = key;
    const summary = `第 ${game.round} 轮，${NAMES[game.position]}，物资 ${game.supplies} 箱。`;
    if (screen === 'menu') announce(hasSave ? '继续远征或开始新远征。' : '开始远征，六轮内登上企鹅岛。');
    else if (screen === 'result') announce(`${game.phase === 'won' ? '抵达企鹅岛。' : '远征超时。'}${summary}${summarizeRoute(game)}。`);
    else if (phase === 'roll') announce(`${summary}按回车掷骰。第 ${preset.ferryRound} 轮发船。`);
    else if (phase === 'choice') announce(`${summary}还可走 ${game.remaining} 格。${options.map((route) => `${route.label}${route.reason ? `，${route.reason}` : ''}`).join('。')}。`);
    else if (phase === 'event' && game.pending) announce(`${game.pending.title}。${game.pending.text}。${game.pending.effectLabel}。按回车继续。`);
  }

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', resetOfficeEventTimer);
    observer.disconnect(); stopOffline(); motion.dispose(); hud.dispose(); stage.dispose();
  }
  canvas.addEventListener('webglcontextlost', () => {
    close(); fallback('3D 图形连接中断。');
  }, { once: true });
  if (import.meta.hot) import.meta.hot.dispose(close);
  raf = requestAnimationFrame(frame);
}

try { launch(createStage()); }
catch (error) {
  console.error('WebGL 初始化失败', error);
  fallback('当前浏览器无法启动 WebGL 2。');
}

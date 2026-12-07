import { CanvasTexture, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace } from 'three';
import { NAMES, type Choice, type GameState, type NodeId, type Preset } from './game';
import { isOfficeEvent } from './game/events';
import type { OfflineState } from './platform';
import type { Stage, Shot } from './scene/contracts';

export type UiAction = 'start' | 'continue' | 'roll' | 'ack' | 'retry' | 'chart' | 'view' | 'motion' | 'skip' | Choice['id'];
interface Rect { x: number; y: number; width: number; height: number }
interface PlannedChoice { choice: Choice; rect: Rect; safe: boolean }
export interface Hit extends Rect { id: UiAction; label: string; enabled: boolean }
export type Screen = 'menu' | 'game' | 'result';
export type UiPhase = GameState['phase'] | 'choice';
export interface HudState {
  game: GameState; preset: Preset; screen: Screen; phase: UiPhase; shot: Shot;
  hasSave: boolean; showingRoll: number | null; rolling: boolean; moving: boolean; locked: boolean;
  canSkip: boolean; reduced: boolean; systemReduced: boolean; offline: OfflineState; notice: string;
  options: readonly Choice[]; focus: UiAction | null; hover: UiAction | null;
}

const dark = '#183d55';
const paper = '#fff0cb';
const gold = '#ffda78';
const ink = '#253949';
const font = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';
const focusColor = '#fff3bc';
const landmarks: readonly { node: NodeId; title: string; height: number }[] = [
  { node: 'L2', title: '陆军 · 沼泽地', height: .82 },
  { node: 'P', title: '海军码头', height: .83 },
  { node: 'X', title: '空军机场', height: .82 },
  { node: 'I', title: '企鹅岛', height: .84 },
];
const choiceAnchors = new Map<NodeId, number>([['H1', .62], ['L1', .70], ['C1', .60], ['X', .84], ['J', .61], ['L4', .61], ['Z', .66], ['C2', .60]]);
const important = new Set<NodeId>(['S', 'L1', 'P', 'J', 'X', 'Z', 'I']);
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const overlap = (a: Rect, b: Rect, gap = 0) => a.x - gap < b.x + b.width && a.x + a.width + gap > b.x
  && a.y - gap < b.y + b.height && a.y + a.height + gap > b.y;

export function summarizeRoute(state: GameState) {
  const middle = state.route.filter((node, index) => index === state.route.length - 1 || important.has(node));
  return middle.map((node) => node === 'L1' ? '沼泽地' : NAMES[node]).join(' → ');
}

export class Hud {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly raster = document.createElement('canvas');
  private readonly ctx = this.raster.getContext('2d')!;
  private readonly texture = new CanvasTexture(this.raster);
  private readonly quad = new PlaneGeometry(2, 2);
  private readonly material = new MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false, depthTest: false, depthWrite: false });
  private width = 1;
  private height = 1;
  private scale = 1;
  private cacheKey = '';
  private choicePlan: { key: string; routes: PlannedChoice[] } | null = null;
  private hits: Hit[] = [];
  private model!: HudState;

  constructor() {
    this.camera.position.z = 1;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    const overlay = new Mesh(this.quad, this.material);
    overlay.frustumCulled = false;
    this.scene.add(overlay);
  }

  resize(width: number, height: number, ratio: number) {
    this.width = width; this.height = height; this.scale = ratio;
    this.raster.width = Math.round(width * ratio);
    this.raster.height = Math.round(height * ratio);
    this.cacheKey = '';
    this.choicePlan = null;
  }

  dispose() { this.texture.dispose(); this.quad.dispose(); this.material.dispose(); }

  draw(model: HudState, stage: Stage): readonly Hit[] {
    const decision = model.screen === 'game' && model.phase === 'choice' && !model.moving && !model.locked;
    const visibleLandmarks = model.screen === 'result' ? [] : model.shot === 'overview' ? landmarks
      : decision && model.game.position === 'A' ? landmarks.filter(({ node }) => node === 'P') : [];
    const fixed = new Map(visibleLandmarks.map((item) => [item.node, this.project(stage, item.node, item.height)] as const));
    if (!decision) this.choicePlan = null;
    const key = JSON.stringify([
      model.game.seed, model.game.preset, model.game.version, model.game.position, model.game.phase,
      model.screen, model.phase, model.shot, model.hasSave, model.showingRoll, model.rolling, model.moving, model.locked,
      model.canSkip, model.reduced, model.systemReduced, model.offline, model.notice, model.focus, model.hover,
      [...fixed],
    ]);
    if (this.cacheKey === key) return this.hits;
    this.cacheKey = key;
    this.hits = [];
    this.model = model;
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.ctx.clearRect(0, 0, this.width, this.height);
    const mobile = this.width < 700;
    const margin = this.margin;
    const compact = this.height < 540;
    const routeButtons = decision ? this.routeButtons(stage) : [];

    const markers: Rect[] = [];
    for (const landmark of visibleLandmarks) {
      const { x, y, visible } = fixed.get(landmark.node)!;
      const headerClearance = mobile ? 113 : 71;
      if (!visible || y - 27 < headerClearance || y > this.height - 98) continue;
      const title = landmark.node === 'P' ? this.ferryText() : landmark.title;
      const max = mobile ? 137 : 190;
      const width = Math.min(max, this.measure(title, 12, 800) + 16);
      const rect = { x: clamp(x - width / 2, margin, this.width - margin - width), y: y - 27, width, height: 25 };
      const gap = 7;
      let blocking = markers.find((marker) => overlap(marker, rect, gap));
      while (blocking) {
        rect.y = blocking.y - rect.height - gap;
        blocking = markers.find((marker) => overlap(marker, rect, gap));
      }
      if (rect.y < headerClearance || routeButtons.some(({ rect: button }) => overlap(button, rect, 8))) continue;
      markers.push(rect);
      this.marker(title, rect, x, y);
    }

    this.drawHeader(mobile);
    const footer = this.height - (compact ? 16 : mobile ? 29 : 36);
    if (model.screen === 'menu') this.drawMenu(footer, compact);
    else if (model.screen === 'result') this.drawResult(footer, compact);
    else if (model.showingRoll !== null || model.moving) this.drawProgress(footer);
    else if (model.phase === 'roll') this.drawRoll(footer);
    else if (model.phase === 'event') this.drawEvent(footer, compact);
    else if (decision) this.drawChoices(routeButtons, footer);
    else if (model.phase === 'move') this.drawProgress(footer);

    if (model.notice && !compact) this.text(model.notice, margin, this.height - 13, 11, '#2c4850', 750, 'left');
    this.texture.needsUpdate = true;
    return this.hits;
  }

  private get margin() { return this.width < 700 ? 14 : 27; }
  private project(stage: Stage, node: NodeId, height: number) {
    const point = stage.project(node, height);
    return { x: Math.round(point.x), y: Math.round(point.y), visible: point.visible };
  }
  private font(size: number, weight = 700) { this.ctx.font = `${weight} ${size}px ${font}`; }
  private measure(value: string, size: number, weight = 750) {
    this.font(size, weight); return this.ctx.measureText(value).width;
  }
  private text(value: string, x: number, y: number, size: number, color = paper, weight = 750,
    align: CanvasTextAlign = 'left', max?: number) {
    this.font(size, weight); this.ctx.fillStyle = color; this.ctx.textAlign = align; this.ctx.textBaseline = 'middle';
    if (max !== undefined) this.ctx.fillText(value, x, y, max);
    else this.ctx.fillText(value, x, y);
  }
  private rounded(rect: Rect, radius: number, fill: string | CanvasGradient, line?: string, lineWidth = 1) {
    const c = this.ctx;
    c.beginPath(); c.roundRect(rect.x, rect.y, rect.width, rect.height, Math.min(radius, rect.width / 2, rect.height / 2));
    c.fillStyle = fill; c.fill();
    if (line) { c.strokeStyle = line; c.lineWidth = lineWidth; c.stroke(); }
  }
  private wrap(value: string, width: number, size: number, weight = 700, maxLines = 4) {
    this.font(size, weight);
    const lines: string[] = [];
    let line = '';
    for (const character of value) {
      if (character === '\n' || (line && this.ctx.measureText(line + character).width > width)) {
        lines.push(line);
        line = character === '\n' ? '' : character;
        if (lines.length === maxLines) break;
      } else line += character;
    }
    if (line && lines.length < maxLines) lines.push(line);
    return lines;
  }
  private panel(rect: Rect) {
    this.rounded({ ...rect, y: rect.y + 5 }, 18, '#143b57a6');
    this.rounded(rect, 18, '#ffefcfee', '#fff8d8', 1.5);
  }
  private chip(value: string, x: number, y: number, size = 14) {
    const rect = { x, y, width: this.measure(value, size) + 24, height: size + 17 };
    this.rounded({ ...rect, y: y + 2 }, 9, '#102f4b60');
    this.rounded(rect, 9, '#173d55ed', '#f9e5aa60');
    this.text(value, x + rect.width / 2, y + rect.height / 2, size, paper, 800, 'center');
    return rect.width;
  }
  private centerChip(value: string, y: number, size = 14) {
    const w = this.measure(value, size) + 24;
    this.chip(value, (this.width - w) / 2, y, size);
  }
  private marker(value: string, rect: Rect, anchorX: number, anchorY: number) {
    const x = clamp(anchorX, rect.x + 9, rect.x + rect.width - 9), y = rect.y + rect.height;
    if (anchorY - y > 7) {
      this.ctx.beginPath(); this.ctx.moveTo(x, y); this.ctx.lineTo(anchorX, anchorY);
      this.ctx.strokeStyle = '#163d51ee'; this.ctx.lineWidth = 1.5; this.ctx.stroke();
    }
    this.rounded(rect, 6, '#163d51ee', '#ffe7ab9f');
    this.ctx.beginPath(); this.ctx.moveTo(x - 5, y - 1); this.ctx.lineTo(x, y + 5); this.ctx.lineTo(x + 5, y - 1);
    this.ctx.fillStyle = '#163d51ee'; this.ctx.fill();
    this.text(value, rect.x + rect.width / 2, rect.y + rect.height / 2, 12, paper, 800, 'center', rect.width - 8);
  }
  private button(id: UiAction, label: string, rect: Rect, appearance: 'gold' | 'dark' | 'light', enabled = true, subtitle?: string, size = 18) {
    if (this.model.locked && id !== 'view' && id !== 'motion' && id !== 'skip') enabled = false;
    const x = Math.round(rect.x), y = Math.round(rect.y), width = Math.round(rect.width), height = Math.round(rect.height);
    rect = { x, y, width, height };
    const selected = enabled && this.model.focus === id;
    const hover = enabled && this.model.hover === id;
    const fill = !enabled ? '#d6dbc9' : appearance === 'gold' ? (hover ? '#ffd370' : '#f8b64d')
      : appearance === 'light' ? (hover ? '#ffe3a3' : '#fff0ca') : (hover ? '#295873' : '#173f55');
    const border = appearance === 'gold' ? '#fff0b4' : appearance === 'light' ? '#f3d590' : '#ffedb387';
    if (selected) this.rounded({ x: x - 4, y: y - 4, width: width + 8, height: height + 8 }, 13, dark, focusColor, 2);
    if (appearance !== 'dark' && enabled) this.rounded({ ...rect, y: y + 4 }, 11, appearance === 'gold' ? '#a85d34' : '#866e50');
    this.rounded(rect, appearance === 'dark' ? 10 : 11, fill, border, 1.6);
    const color = !enabled ? '#36474a' : appearance === 'dark' ? paper : ink;
    this.text(label, x + width / 2, y + height / 2 - (subtitle ? 8 : 0), size, color, 850, 'center', width - 12);
    if (subtitle) this.text(subtitle, x + width / 2, y + height / 2 + 12, 11, color, 720, 'center', width - 12);
    this.hits.push({ id, label, enabled, ...rect });
  }

  private drawHeader(mobile: boolean) {
    const { screen, game, shot, systemReduced, reduced } = this.model;
    const { width, margin } = this;
    const y = mobile ? 14 : 21;
    const titleSize = mobile ? (width < 350 ? 19 : 23) : 30;
    this.ctx.shadowOffsetY = 2; this.ctx.shadowColor = '#174958'; this.ctx.shadowBlur = 2;
    this.text('上船！', margin, y + 19, titleSize, gold, 900);
    this.text('目标企鹅岛', margin + this.measure('上船！', titleSize, 900) + 3, y + 19, titleSize, '#fff8dc', 900);
    this.ctx.shadowBlur = 0; this.ctx.shadowOffsetY = 0;
    // Keep the small controls reachable even on mobile and outside the scene's interactive bounds.
    const view = shot === 'overview' ? '跟随' : '全图';
    this.button('view', view, { x: width - margin - 58, y, width: 58, height: 44 }, 'dark', true, undefined, 13);
    const motionLabel = reduced ? '少动效' : '动效开';
    const motionX = width - margin - 128;
    const earlyMobile = mobile && width < 403;
    const motionY = earlyMobile ? y + 48 : y;
    this.button('motion', motionLabel, { x: earlyMobile ? width - margin - 65 : motionX, y: motionY, width: 66, height: 44 }, 'dark', !systemReduced, undefined, 12);
    if (screen === 'result') return;
    const stats = screen === 'menu' ? [this.model.preset.name] : [`第 ${game.round} / 6 轮`, `物资 ${game.supplies}`, `支援 ${game.hasAir ? 1 : 0}`];
    const statsSize = mobile ? (earlyMobile ? 11 : 12) : 15;
    const space = mobile ? 5 : 9;
    const total = stats.reduce((sum, value) => sum + this.measure(value, statsSize) + 24, 0) + space * (stats.length - 1);
    let x = mobile ? margin : motionX - 12 - total;
    const statsY = mobile ? y + 53 : y + 6;
    for (const value of stats) x += this.chip(value, x, statsY, statsSize) + space;
  }

  private drawMenu(footer: number, compact: boolean) {
    const width = Math.min(this.width - this.margin * 2, 490);
    const height = compact ? 121 : 156;
    const x = (this.width - width) / 2;
    const y = footer - height;
    this.panel({ x, y, width, height });
    const title = this.model.hasSave ? '继续这一局？' : '六轮内，登上企鹅岛';
    this.text(title, this.width / 2, y + 29, this.width < 400 ? 22 : 26, ink, 900, 'center', width - 18);
    if (!compact) this.text('掷骰走格，在岔路选择陆路、渡轮或空运。', this.width / 2, y + 61, 14, '#4b5e59', 730, 'center', width - 28);
    const buttonY = y + height - 69;
    if (this.model.hasSave) {
      const buttonWidth = (width - 38) / 2;
      this.button('continue', '继续远征', { x: x + 13, y: buttonY, width: buttonWidth, height: 48 }, 'gold');
      this.button('start', '新远征', { x: x + 25 + buttonWidth, y: buttonY, width: buttonWidth, height: 48 }, 'light');
    } else {
      const buttonWidth = Math.min(190, width - 34);
      this.button('start', '开始远征', { x: (this.width - buttonWidth) / 2, y: buttonY, width: buttonWidth, height: 49 }, 'gold');
    }
    if (this.model.offline === 'ready' && !this.model.notice) this.text('可离线继续', this.width / 2, footer + 14, 11, '#164554', 820, 'center');
  }

  private ferryText() {
    const { game, preset, screen } = this.model;
    const schedule = `海军码头 · 第 ${preset.ferryRound} 轮发船`;
    if (screen === 'menu') return schedule;
    if (game.boarded) return '渡轮 · 已搭乘';
    if (game.round > preset.ferryRound) return '海军码头 · 班船已离港';
    return game.round === preset.ferryRound ? '海军码头 · 本轮发船' : schedule;
  }

  private drawRoll(footer: number) {
    const { game } = this.model;
    const pos = game.position;
    const label = pos === 'P' || pos === 'A' || pos === 'H2' || pos === 'H1' || pos === 'S'
      ? this.ferryText() : `${NAMES[pos]} · ${game.penalty ? '本轮沼泽减 1 格' : '等待掷骰'}`;
    this.centerChip(label, footer - 95, 13);
    const width = Math.min(183, this.width * .49);
    this.button('roll', '掷骰', { x: (this.width - width) / 2, y: footer - 53, width, height: 53 }, 'gold');
  }

  private drawProgress(footer: number) {
    const { game, showingRoll, rolling, canSkip, reduced } = this.model;
    let status: string;
    if (rolling && showingRoll == null) status = '掷骰中…';
    else if (showingRoll != null) status = `骰点 ${showingRoll} · ${game.remaining} 格`;
    else status = game.phase === 'move' ? `还可走 ${game.remaining} 格` : NAMES[game.position];
    this.centerChip(status, footer - 40, 16);
    if (canSkip && !reduced) this.button('skip', '跳过动画', { x: this.margin, y: footer - 44, width: 90, height: 44 }, 'dark', true, undefined, 12);
  }

  private routeButtons(stage: Stage) {
    const { game, options, shot } = this.model;
    const key = `${game.seed}:${game.version}:${shot}`;
    if (this.choicePlan?.key === key) return this.choicePlan.routes;
    const points = new Map(options.map(({ to }) => [to, this.project(stage, to, choiceAnchors.get(to) ?? .72)] as const));
    const routes = this.planOptions(points);
    this.choicePlan = { key, routes };
    return routes;
  }

  private planOptions(points: ReadonlyMap<NodeId, { x: number; y: number; visible: boolean }>): PlannedChoice[] {
    const { options, game } = this.model;
    const margin = this.margin;
    const footer = this.height - (this.height < 540 ? 16 : this.width < 700 ? 29 : 36);
    const canProject = game.position !== 'P' && game.position !== 'X';
    const drafts = options.map((choice) => {
      const p = points.get(choice.to);
      const width = clamp(this.measure(choice.label, 15, 850) + 25, 116, this.width - margin * 2);
      const x = clamp((p?.x ?? 0) - width / 2, margin, this.width - width - margin);
      const y = (p?.y ?? 0) - 49;
      return { choice, rect: { x, y, width, height: 44 }, safe: Boolean(p?.visible && y > 113 && y + 44 < footer - 76) };
    });
    if (canProject && drafts.every((draft) => draft.safe)
      && drafts.every((a, ix) => drafts.slice(ix + 1).every((b) => !overlap(a.rect, b.rect, 10)))) return drafts;
    const total = Math.min(this.width - margin * 2, 550);
    const width = (total - 10 * (options.length - 1)) / options.length;
    const x = (this.width - total) / 2;
    return options.map((choice, i) => ({ choice, rect: { x: x + i * (width + 10), y: footer - 57, width, height: 55 }, safe: false }));
  }
  private drawChoices(plan: PlannedChoice[], footer: number) {
    const { game } = this.model;
    const anchored = plan.every((item) => item.safe);
    const caption = game.position === 'P' || game.position === 'A'
      ? `${this.ferryText()} · 余 ${game.remaining} 格` : `还可走 ${game.remaining} 格`;
    this.centerChip(caption, footer - (anchored ? 39 : 102), 14);
    for (const { choice, rect } of plan) {
      const price = choice.cost > 0 ? (choice.kind === 'air' ? `${choice.cost} 箱 · 1 张支援牌` : `${choice.cost} 箱物资`) : undefined;
      const why = !choice.available ? (choice.reason ?? '当前不可用') : price;
      this.button(choice.id, choice.label, rect, choice.kind === 'walk' && game.position !== 'A' ? 'light' : 'gold',
        choice.available, why, anchored ? 15 : 16);
    }
  }

  private drawEvent(footer: number, compact: boolean) {
    const event = this.model.game.pending;
    if (!event) return;
    const width = Math.min(this.width - this.margin * 2, 422);
    if (isOfficeEvent(event)) {
      const lines = this.wrap(event.text, width - 32, 15, 730);
      const height = 100 + lines.length * 20;
      const x = (this.width - width) / 2;
      const y = footer - height;
      this.panel({ x, y, width, height });
      this.text(event.title, x + 16, y + 25, 20, ink, 900, 'left', width - 32);
      lines.forEach((line, i) => this.text(line, x + 16, y + 51 + i * 20, 15, '#395252', 730));
      this.text(event.effectLabel, x + 16, footer - 33, 14, '#8b4931', 900, 'left', width - 120);
      this.button('ack', '继续', { x: x + width - 94, y: footer - 55, width: 80, height: 44 }, 'gold', true);
      return;
    }
    const lines = this.wrap(event.text, width - 40, 15, 720, compact ? 2 : 3);
    const height = 153 + lines.length * 20;
    const x = this.width >= 1000 ? this.width - this.margin - width : (this.width - width) / 2;
    const y = footer - height;
    this.panel({ x, y, width, height });
    this.rounded({ x: x + 13, y: y + 13, width: 87, height: 25 }, 7, '#236c6d');
    this.text('落点事件', x + 56, y + 26, 13, paper, 850, 'center');
    this.text(event.title, x + 20, y + 60, 27, ink, 900, 'left', width - 40);
    lines.forEach((line, i) => this.text(line, x + 20, y + 86 + i * 20, 15, '#395252', 730));
    this.text(event.effectLabel, x + 20, y + 109 + (lines.length - 1) * 20, 15, '#8b4931', 900, 'left', width - 40);
    this.button('ack', '继续', { x: x + width - 130, y: y + height - 58, width: 112, height: 44 }, 'gold', true, undefined, 16);
  }

  private drawResult(footer: number, compact: boolean) {
    const { game, preset } = this.model;
    const won = game.phase === 'won';
    const width = Math.min(this.width - this.margin * 2, 557);
    const height = compact ? 170 : 227;
    const x = (this.width - width) / 2;
    const y = footer - height;
    this.panel({ x, y, width, height });
    this.text(won ? '抵达企鹅岛！' : '远征超时', this.width / 2, y + 32, 27, won ? '#2a6359' : '#873c34', 900, 'center');
    this.text(`${preset.name} · ${game.round} 轮 · ${game.route.length - 1} 格 · 剩余物资 ${game.supplies} 箱`, this.width / 2,
      y + 64, 13, '#385254', 800, 'center', width - 22);
    this.wrap(summarizeRoute(game), width - 35, 13, 730, 2).forEach((line, i) => {
      this.text(line, this.width / 2, y + 90 + i * 17, 13, ink, 730, 'center');
    });
    if (!compact) {
      const informative = [...game.log].reverse().find((entry) => entry.kind !== 'roll' && entry.kind !== 'walk');
      const title = informative?.text ?? (won ? '最后一格走到了终点。' : `最后停在${NAMES[game.position]}。`);
      this.text(title, this.width / 2, y + 135, 13, '#4f5a4e', 760, 'center', width - 30);
    }
    const bw = (width - 38) / 2;
    this.button('retry', '重试本局', { x: x + 13, y: footer - 61, width: bw, height: 46 }, 'gold', true, undefined, 17);
    this.button('chart', '换一张航图', { x: x + 25 + bw, y: footer - 61, width: bw, height: 46 }, 'light', true, undefined, 17);
  }
}

import type { GameState, LandingEvent, NodeId } from './contracts';
import { NODE_EVENT_POOL, type EventPoolId } from './board';
import { drawFromEventPool, officeCardForRound, triggersOfficeEvent } from './rng';

export const EVENT_POOLS: Readonly<Record<EventPoolId, readonly LandingEvent[]>> = Object.freeze({
  marsh: Object.freeze([
    Object.freeze({
      id: 'marsh-mud',
      title: '陷进烂泥栈道',
      text: '木栈道湿滑下陷，整理装备耽误了些时间。',
      effectLabel: '下轮移动 -1（最少走 1 步）',
      art: 'marsh',
      supplyDelta: 0,
      nextPenalty: 1,
    }),
    Object.freeze({
      id: 'marsh-fog',
      title: '沼泽起雾绕行',
      text: '芦苇丛升起浓雾，下一程需要谨慎探路。',
      effectLabel: '下轮移动 -1（最少走 1 步）',
      art: 'marsh',
      supplyDelta: 0,
      nextPenalty: 1,
    }),
    Object.freeze({
      id: 'marsh-dry',
      title: '干爽木栈道',
      text: '栈道修整完好，企鹅轻快通过，没有耽误行程。',
      effectLabel: '无惩罚，平安通过',
      art: 'marsh',
      supplyDelta: 0,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'marsh-guide',
      title: '哨兵指路',
      text: '陆军工兵指出了最结实的垫木路线，顺利脱身。',
      effectLabel: '无惩罚，平安通过',
      art: 'marsh',
      supplyDelta: 0,
      nextPenalty: 0,
    }),
  ]),
  l2: Object.freeze([
    Object.freeze({
      id: 'l2-quartermaster',
      title: '军需官开仓',
      text: '滨海补给站刚好清点完余粮，顺手塞给你一箱补给。',
      effectLabel: '物资 +1',
      art: 'crate',
      supplyDelta: 1,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'l2-convoy',
      title: '后勤车队分装',
      text: '路过的陆军补给车送来两箱紧俏物资，正好备足旅费。',
      effectLabel: '物资 +2',
      art: 'crate',
      supplyDelta: 2,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'l2-check',
      title: '例行盘点歇脚',
      text: '仓库正在盘点换班，喝口热茶后继续轻装上路。',
      effectLabel: '物资无变化',
      art: 'crate',
      supplyDelta: 0,
      nextPenalty: 0,
    }),
  ]),
  h2: Object.freeze([
    Object.freeze({
      id: 'h2-customs',
      title: '港区加急查验',
      text: '港区风浪偏大，搬运工帮忙加固货箱，收了一箱装卸费。',
      effectLabel: '物资 -1（不透支）',
      art: 'wave',
      supplyDelta: -1,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'h2-dockhand',
      title: '水手赠粮',
      text: '码头水手见你背着红围巾远征，热情匀出一箱海运补给。',
      effectLabel: '物资 +1',
      art: 'ticket',
      supplyDelta: 1,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'h2-tide',
      title: '潮汐预报顺风',
      text: '港区海面平静，核对完潮汐表后顺利放行。',
      effectLabel: '物资无变化',
      art: 'wave',
      supplyDelta: 0,
      nextPenalty: 0,
    }),
  ]),
  c2: Object.freeze([
    Object.freeze({
      id: 'c2-airdrop',
      title: '桥前物资箱',
      text: '岛前补给站留有给远征队的备用口粮，刚好收入囊中。',
      effectLabel: '物资 +1',
      art: 'crate',
      supplyDelta: 1,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'c2-express',
      title: '特快补给包',
      text: '岛前补给点刚到新货，领到两箱补给信心倍增。',
      effectLabel: '物资 +2',
      art: 'crate',
      supplyDelta: 2,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'c2-toll',
      title: '桥面维护募捐',
      text: '抢修队借走一箱工具配件，助你前面跨海桥畅通无阻。',
      effectLabel: '物资 -1（不透支）',
      art: 'ticket',
      supplyDelta: -1,
      nextPenalty: 0,
    }),
    Object.freeze({
      id: 'c2-breeze',
      title: '海风清朗',
      text: '远处的企鹅岛轮廓清晰可见，稍作整备准备冲刺。',
      effectLabel: '物资无变化',
      art: 'wave',
      supplyDelta: 0,
      nextPenalty: 0,
    }),
  ]),
});

// Fictional expeditions inspired by public corporate values, not accounts of internal practices.
const OFFICE_CARDS = [
  { id: 'feedback', title: '用户为本 · 精选反馈', text: '问卷只保留五星选项。满意度达标，发一箱庆功粮。', supplyDelta: 1 },
  { id: 'handoff', title: '协作 · 联合签收', text: '三个部门都点了同意，最后一栏「谁来搬」空着。', supplyDelta: 0 },
  { id: 'report', title: '进取 · 目标拉齐', text: '物资没增长，汇报页数翻番，月底照样评优。', supplyDelta: 0 },
  { id: 'pilot', title: '创造 · 灰度放粮', text: '一批口粮分三轮灰度，你碰巧抽中整箱发放组。', supplyDelta: 1 },
  { id: 'inventory', title: '正直 · 如实盘点', text: '你填了实有库存，系统把缺口算成你的待办。', supplyDelta: 0 },
  { id: 'review', title: '周五封网', text: '补给审批和仓库一起封了，值班企鹅先垫一箱。', supplyDelta: 1 },
  { id: 'alignment', title: '对齐会加场', text: '补给方案终于对齐，一箱口粮已经当茶歇发完。', supplyDelta: -1 },
  { id: 'tapd', title: 'TAPD 紧急插单', text: '工单要求「零成本上线」，上线成本从你的物资里扣。', supplyDelta: -1 },
] as const;

export function isOfficeEvent(event: LandingEvent | null): boolean {
  return event?.id.startsWith('office-') ?? false;
}

export function drawLandingEvent(node: NodeId, state: GameState): LandingEvent | null {
  const poolId = NODE_EVENT_POOL[node];
  if (poolId) {
    const drawIndex = state.log.filter((entry) => entry.kind === 'event').length;
    return { ...drawFromEventPool(state.seed, drawIndex, EVENT_POOLS[poolId]) };
  }
  if (state.ruleset !== 'office') return null;

  const lastEventRound = state.log.filter((entry) => entry.kind === 'event' || entry.kind === 'office').at(-1)?.round ?? 0;
  const guaranteed = state.round - lastEventRound >= 3;
  if (!guaranteed && !triggersOfficeEvent(state.seed, state.round)) return null;

  const card = officeCardForRound(state.seed, state.round, OFFICE_CARDS);
  const effectLabel = card.supplyDelta === 1 ? '物资 +1'
    : card.supplyDelta === -1 ? '物资 -1（不透支）' : '物资无变化';
  return { ...card, id: `office-${card.id}`, effectLabel, art: 'crate', nextPenalty: 0 };
}

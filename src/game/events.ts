import type { LandingEvent, NodeId } from './contracts';
import { NODE_EVENT_POOL, type EventPoolId } from './board';
import { drawFromEventPool } from './rng';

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

export function drawLandingEvent(
  node: NodeId,
  seed: number,
  drawIndex: number,
): LandingEvent | null {
  const poolId = NODE_EVENT_POOL[node];
  if (!poolId) {
    return null;
  }
  const picked = drawFromEventPool(seed, drawIndex, EVENT_POOLS[poolId]);
  return { ...picked };
}

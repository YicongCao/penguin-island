# 3D 版范围与协作接口

用户否决了旧版 2D 地图＋网页侧栏，审阅了第二稿 3D 概念图（陆军沼泽、海军码头、空军机场），并明确批准开始开发。旧 [`design-brief.md`](design-brief.md) 仅在与本稿相容处适用。原 2D 实现不作为渲染入口。概念稿参考任天堂 [Jamboree 棋盘模式](https://www.nintendo.com/en-gb/Games/Nintendo-Switch-games/Super-Mario-Party-Jamboree-2591147.html) 和 [Superstars 棋盘事件](https://play.nintendo.com/news-tips/tips-tricks/mario-party-superstars-tips-5-boards/) 的掷骰→移动→落点节奏；不复用其模型、声音、IP、多人或小游戏。

## 本版范围

- 中文、单人纯单机。一个可见的全屏 Canvas，Three.js 同屏渲染棋盘、角色、骰子、动作、事件与 HUD，无网页侧栏；键盘和读屏可用无视觉占位的语义辅助节点。手机镜头跟随棋子，可切换全图。
- 六轮，每轮玩家手动掷一次实际随机的 1–6 面骰。自动沿有向路走足掷出的格数，只在岔路、码头或机场等需要决定时暂停，选完继续走；掷骰前不能走，不能随意停下、等候或重复掷骰。进入 I 立即胜利，即使还剩移动点；第六轮结束仍未到 I 则失败。路线、物资、骰点和关键事件用于复盘。
- 拓扑保留概念图与原策划道路（S-A-L1-L2-L3-L4-L5-J，A-H1-H2-P，P-L4，P ferry J，J-C1-C2-C3-Z、J-X、X-C2、X air Z、Z-E1-E2-E3-E4-I）。不保留固定点数、绝对步班船、逐步行动与六张轮首事件。轮次与船期数据化，换航图轮换：早潮第 2 轮、晚潮第 3 轮、雾港第 4 轮。船当轮在码头、下一轮离开；过船 / 空运需还剩至少 1 格移动力，消耗该格并分别扣除 1、3 箱物资，机场另外消耗唯一支援牌；预算不足或错过仍保证陆路出口。不使用固定奖励诱导重掷。
- 初始物资 3、支援 1。陆路的 L1、L3 是沼泽格，路线通过可数的木栈道；试作沼泽事件池减来轮一步（最少走一格）/不触发惩罚。L2 补给站、H2 港区、C2 岛前站是其他不同的随机事件池。只有最后停住时抽（骰点用尽），走过、转场、刷新都不抽；奖励不透支物资。停在第六轮事件后允许确认看完再送往结算。
- 新开局使用浏览器熵种子；同局重试复现骰点和相同落点顺序的抽卡；不同选择不改变骰点序列（骰子 RNG 与事件 RNG 分开）。每次确认动作同步存档，刷新动画不重复扣资或抽卡。生产首次完整加载后可离线刷新和恢复。默认静音，有降低动效及跳过。无第三方资源请求。

## 接口与分工

`src/game/contracts.ts` 为共同冻结的接口。开发部在 `src/game/`（除 contracts.ts）实现 `index.ts` 规则与单测；美工部仅在 `src/scene/` 实现 `createStage()` 与原创模型，接口见 `src/scene/contracts.ts`。主 Agent 负责 WebGL 集成、Canvas HUD、输入、存档生命周期和离线构建。测试部独立 Playwright 验收构建。

稳定的浏览器检查面：可见画布 `canvas#voyage`。画布提供只读 DOM 数据 `data-screen=menu|game|result|unsupported`、`data-phase=roll|move|choice|event|won|lost`、`data-animating=true|false`、`data-round`、`data-position`、`data-roll`（未掷 0）、`data-supplies`、`data-remaining`、`data-ferry-round`、`data-seed`、`data-offline=ready|preparing|unavailable`。`data-actions` 是 `[{id,label,enabled,x,y,width,height}]`（画布内 CSS px，左上角原点），测试真实点击这些可见区域。常用按钮 ID `start`、`continue`、`roll`、`go:NODE`、`ferry`、`air`、`ack`、`retry`、`chart`、`view`、`motion`、`skip`。储存键 `penguin-island.three-v1`。键盘：Tab 聚焦画布，方向左右选择，Enter/Space 确认，V 切换景别。

## 完成口径

可从开始实玩到成功和超时两个结算，走过三个地标，核对船期、空运与沼泽规则；检查真实随机的新种子和可复现重试、跨动画刷新、随机卡刷新不重放、连点、手机宽度与命中、键盘、减少动态、生产离线新标签恢复、WebGL 缺失的可读提示。按批准的概念图比对全图、岔路、三个地标、事件、手机跟镜。无远端，不发布公网。

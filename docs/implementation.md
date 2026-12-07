# 首版实现接口

原始需求：[策划案](design-brief.md)。React + TypeScript + Vite；纯本地，直接在 Git 工区工作，不发布。

- 规则分支编写 `src/game/**`（含单测）。建议导出 `PRESETS`、`NODES`、`WALK_EDGES`、`EVENTS`、`createGame`、`getActions`、`applyAction`、`getArrivalPreview` 和可靠存档解析。所有动作可预览，注明目标、步数、物资及不可用原因；动作处理接受预期的状态版本或至少确保界面可用单调版本去重。先通知主 Agent 确切类型以供对接。
- 美工分支编写 `src/board/**`、原创可编辑 SVG、主题 CSS 或视觉说明。地图是纯展示 + 可选动作：不直接更新规则、物资、时钟。以 `Board.tsx` 的 `default export Board` 对接；props 如下。路线以策划案为准。临时边（B/F）仅当前生效时点亮，空投位置当前可见。
- 主分支集成应用壳、面板、状态存储、版本化离线、运行和说明；独立测试按策划案验证生产构建。

```ts
interface BoardProps {
  position: string;
  previousPosition?: string;
  motion?: 'walk' | 'ferry' | 'airlift' | 'shortcut';
  targets: readonly { id: string; node: string; kind: 'walk' | 'ferry' | 'airlift' | 'shortcut'; label: string }[];
  onTarget: (id: string) => void;
  airdropNode?: string;
  shortcut?: 'land' | 'bridge';
  reducedMotion?: boolean;
  disabled?: boolean;
}
```

策划案三条通关路线与手算成本为不可回归项。未规定的边缘可先采用最朴素的行为并在回执说明；不要将概念美术示例当作额外规则来源。

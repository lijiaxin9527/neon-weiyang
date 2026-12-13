# 霓虹未央 · 源码快照 v0.2

这是发布在 GitHub Pages 上的游戏源码快照。根目录的 `index.html` 是可玩的构建产物；本目录是完整可开发工程。

## 本地运行

```bash
cd source
npm install
dev npm run dev        # http://127.0.0.1:5181
```

构建 / 测试：

```bash
npm run build
npm test
npm run make:single
```

## 目录

- `src/game/battle.ts`：战斗状态机、三段普攻、飞颅锁杀、Boss AI
- `src/game/renderer.ts`：2.5D 场景、跑动、连招动作、飞颅绘制
- `src/game/data.ts`：三职业、七技能、副本、品质、强化参数
- `src/ui.ts`：主城、背包、锤击锻刀、商店、战斗 HUD
- `tests/`：状态、战斗、平衡测试

v0.2 新增：左下摇杆、奔跑动作、1A/2A/3A 三段连招、飞颅锁杀、锤击强化动画与成功/失败演出。

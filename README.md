# 一字千军（Ink Word Duel）

水墨汉字偏旁 1v1 策略斗法游戏 —— 包含 **Cocos Creator 3.8 核心战斗引擎与视图组件**、**浏览器可玩 Web 垂直切片**、**万局蒙特卡洛平衡性仿真套件** 以及 **生产级水墨美术/特效/语音资源包**。

## 核心特性

- **确定性战斗核心（[assets/scripts/core/BattleSim.ts](assets/scripts/core/BattleSim.ts)）**：零临时数组分配的固定帧率（100ms tick）3×5 棋盘战斗模拟器，支持 10 大母字根与 30 个合成汉字（30 条配方）、偏旁合成与拆解、5 波推进与加时死斗、AI 导演策略（新手引导/常规对战/近失卡点）以及濒死【镇纸护印】激励技能接口。
- **水墨视听与打击感（`assets/scripts/view/`）**：
  - `BattleSceneController.ts` / `HomeSceneController.ts`：完整战斗与首页大营控制器（含 15 秒首局引导、《千字兵谱》图鉴、墨玉养成与【设擂斗字】）。
  - `InkTileNode.ts` / `JuiceManager.ts` / `InkVfxPlayer.ts`：棋子拖拽高亮、攻击顿帧、阻尼震屏、宣纸残墨拓印、阵亡拆字碎片与帧动画特效播放。
  - `SoundJuiceService.ts`：基于 WebAudio 的五声音阶连合升调与程序化水墨音效合成。
- **浏览器可玩垂直切片（`web/`）**：基于 Vite + TypeScript 直接驱动 `BattleSim.ts`，开箱即玩，支持首页大营/图鉴/设擂、明/暗主题切换、首局引导、Web 音效与水墨 VFX/语音资源预加载。
- **平衡性仿真与自动化门禁（`tools/`、`tests/`）**：
  - [tools/monte_carlo_sim.ts](tools/monte_carlo_sim.ts)：支持万局蒙特卡洛对局仿真与 Gate 0 进阶评测（四象限胜率/选取率分析、Bot 梯度、养成压测与守擂阵破阵率统计）。
  - [tools/subset_font.py](tools/subset_font.py)：基于 `fonttools` 的书法字体子集裁剪工具。
  - [tools/qa_docs_hygiene.py](tools/qa_docs_hygiene.py)：纯 Python 3 标准库文档卫生门禁脚本。
  - `tests/`：涵盖战斗模拟、合成配方配置校验、本地存档与 `?arena=` 安全校验及蒙特卡洛回归的 Vitest 测试套件（4 文件 / 26 项用例）。

## 文档导航

- **开发与协作宪章（L0）**：[AGENTS.md](AGENTS.md)
- **全仓文档总索引（L1）**：[docs/INDEX.md](docs/INDEX.md)（按任务意图路由至 `design/`、`architecture/`、`decisions/`、`workflows/`、`status/` 共 19 篇单主题活文档）
- **当前版本基线与待办**：[docs/status/current_milestone_and_backlog.md](docs/status/current_milestone_and_backlog.md)
- **文档治理规范**：[docs/workflows/documentation_governance.md](docs/workflows/documentation_governance.md)

## 目录结构

```text
ink-word-duel/
├── AGENTS.md                           # L0 开发与协作宪章（高频红线与门禁）
├── docs/                               # L1–L4 分层文档体系（总索引见 docs/INDEX.md）
├── assets/
│   ├── main_bundle/
│   │   ├── configs/words.json          # 棋盘规格、10 母字根、30 合成汉字与 30 配方
│   │   ├── textures/                   # 生产级 WebP 背景与 UI 贴图
│   │   └── vfx/                        # 主包特效图集与配置
│   ├── remote_bundle/
│   │   ├── marketing/                  # 渠道图标、启动页与分享卡
│   │   ├── vfx/                        # 远程包进阶特效图集与配置
│   │   └── voices/                     # 14 句汉字技能与胜负播报 MP3 语音
│   └── scripts/
│       ├── core/BattleSim.ts           # 核心确定性战斗引擎
│       └── view/                       # Cocos Creator 视图、打击感与音效组件
├── web/                                # Vite 浏览器可玩垂直切片
├── tools/                              # 蒙特卡洛仿真、字体子集与文档卫生门禁
├── tests/                              # Vitest 单元测试与回归测试（26 项用例）
├── types/cc.d.ts                       # Cocos Creator 类型声明
├── asset_gallery.html                  # 资产质检与验收画廊
└── raw_assets/asset_qa_report.json     # 资产压缩与尺寸质检报告（67/67 PASS）
```

## 快速开始

```bash
# 安装依赖
npm install

# 启动浏览器可玩版本（默认 http://localhost:5173）
npm run dev

# 类型检查
npm run typecheck

# 运行自动化测试（单元测试 + 回归测试）
npm test

# 构建 Web 生产产物（输出至 dist-web/）
npm run build:web

# 运行蒙特卡洛平衡性仿真
npm run sim
npm run sim:10k
npm run sim:gate0

# 运行文档卫生门禁
npm run qa:docs
```

## 技术栈

- **语言与引擎**：TypeScript 5.7、Cocos Creator 3.8（核心脚本与视图架构）
- **Web 构建与测试**：Vite 6、Vitest 2、tsx
- **工具链**：Python 3（文档卫生门禁、`fonttools` 字体子集化）

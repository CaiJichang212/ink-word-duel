---
id: architecture-engineering_spec_and_contracts
title: 工程架构 SPEC、模块边界与核心契约
category: architecture
status: active
last_verified: 2027-01-01
when_to_read:
  - 需要了解 core/view/platform/web 分层边界与当前真实目录
  - 修改 BattleSim / SynthesisEngine 等核心层 API、事件模型或数据契约前
  - 需要了解首包预算、程序化水墨渲染与打击感（Game Juice）技术方案
keywords: [architecture, BattleSim, SynthesisEngine, contract, determinism, bundle budget, 分层, 契约, 首包, 确定性]
ssot_for: 工程分层与模块边界、core 层数据与 API 契约及关键不变量、资源包预算与程序化渲染方案
---

# 工程架构 SPEC、模块边界与核心契约

> 技术栈 TypeScript 5.7 + Cocos Creator 3.8（视图）+ Vite Web 垂直切片。**核心原则：纯逻辑层 `core/` 零引擎耦合**（不引用 `cc`），可在 Node 下秒跑万局仿真与 Vitest；表现层只消费 `BattleSim` 事件播 Tween。早期设计的 `WordSchema/SynthesisMap/DirectorAI` 三文件已**内聚进单文件 [BattleSim.ts](../../assets/scripts/core/BattleSim.ts)**。玩法意图见 [game_design_gdd.md](../design/game_design_gdd.md)。

## 一、分层与当前目录

```text
ink-word-duel/
├── assets/
│   ├── main_bundle/        # 首包：configs/words.json、textures/{bg,ui}、vfx/（WebP 图集 + JSON）
│   ├── remote_bundle/      # 远程包：marketing/、vfx/、voices/（MP3 语音 + manifest）
│   └── scripts/
│       ├── core/BattleSim.ts   # 确定性核心：数据结构 + SynthesisEngine + BattleSim + AI 导演
│       └── view/               # Cocos 表现层：Battle/HomeSceneController、InkTileNode、
│                               #   JuiceManager、InkVfxPlayer、InkAssetManifest、SoundJuiceService
├── web/src/                # Vite 垂直切片：main.ts、profile.ts(存档)、assets.ts、sound.ts
├── tools/                  # monte_carlo_sim.ts、subset_font.py
├── tests/                  # Vitest（4 文件 26 用例）
└── types/cc.d.ts           # Cocos 类型声明（core 不依赖）
```

| 层 | 职责 | 边界规则 |
| --- | --- | --- |
| `core/` | 数据契约、合成、战斗结算、AI 导演 | 零 `cc`/DOM 依赖；不读时钟（种子 RNG）；不分配临时数组 |
| `view/` | 订阅事件播 Tween/VFX/音效，转发拖拽输入到 core API | 不改 core 状态，只调用 core 公共方法；用 `JuiceManager.getSimDeltaMs` 处理顿帧后再 `sim.step` |
| `web/` | 浏览器版主循环 + `WebProfileService`（localStorage 存档、守擂快照校验） | 直接驱动 `BattleSim`；外围经济在 `profile.ts` |
| `platform/`（规划） | 微信/抖音广告 `AdService`、云开发 `ArenaCloud` | **未实现**；`BattleSceneController`/`HomeSceneController` 已预留注入钩子，无注入时开发态模拟发奖/URL 分享降级 |

## 二、数据契约（`BattleSim.ts` 导出）

```ts
type WordTier = 1 | 2 | 3;
type Archetype = 'INFANTRY' | 'TANK' | 'SPELL' | 'TOWER' | 'TRICK';
interface WordConfig {
  id: string; name: string; tier: WordTier; archetype: Archetype; tagLabel: string;
  spawnCount: number;             // 0 = 即发法术（不占格，拖入即施放）
  hp: number; atk: number; attackIntervalMs: number;
  moveSpeedCellsPerSec: number;   // 0 = 驻场不动
  rangeCells: number; armorType: 'LIGHT' | 'HEAVY' | 'STRUCTURE' | 'NONE';
  decomposeInto: [string, string] | null;  // 阵亡拆字碎片偏旁
  skill: { effectKey: string; value: number; durationMs: number;
           cooldownMs: number; radiusCells: number; extraParam: number };
}
interface RecipeEntry { partA: string; partB: string; resultId: string }
interface WordsDatabase { version: string; boardSpec: BoardSpec; roots: WordConfig[];
  synthesized: WordConfig[]; recipes: RecipeEntry[]; optionalExpansion?: {...} }
```

关键不变量：

- **汉字本身即唯一键**（`id`），万能墨滴为哨兵 `OMNI_WORD_ID = '★'`。
- **技能以 `skill.effectKey` 绑定确定性处理器**（如 `DETONATE_WOOD`、`BETRAY_TOP_ATK`），新增效果须在 `BattleSim` 施法/周期/被动分支中补处理器，并同步 `web/src/profile.ts` 的可缩放技能键集合与战术描述。
- **`boardSpec` 为配置真源**：cols 3、rows 5、tickMs 100、maxWaves 5、prep 10000、wave 12000、commanderHp 1500、inkBenchSize 5、startingInk 6、inkPerWave 5（数值含义见 GDD）。
- `tests/synthesis_and_config.test.ts` 校验配方/字库一致性，改 `words.json` 后必须跑测试。

## 三、`SynthesisEngine` 契约

构造：`new SynthesisEngine(recipes, wordLookup)`；内部保存 O(1) 无序配对表（键 = 两字按 Unicode 序拼接 `"a+b"`）、拾起高亮反向邻接表与 ★ 候选表。

| 方法 | 契约 |
| --- | --- |
| `tryMerge(a, b, preferred?)` | 可合返回产出字 ID，否则 `null`（视图据此弹性归位）；含 ★ 时按 `preferred` 或默认择优；★+★ 恒 `null` |
| `getMergeCandidates(a, b)` | 返回全部合法产出（★ 多分支时供玩家选择） |
| `getHighlightPreviews(held)` | 返回 `Map<目标字, 结果字>`，按住字块瞬间 O(1) 点亮全盘可合目标（含 ★ 项） |
| `getOmniMergeCandidates(base)` | ★ 与 `base` 的全部产出，按阶位降序（焚/焱/晶优先） |

不变量：配对对称（A+B ≡ B+A）；★ 仅接受另一半为 1 阶的配方；同一结果 `preferred` 与直接结果冲突时返回 `null`。

## 四、`BattleSim` 契约

### 1. 构造与确定性

`new BattleSim(db, options?)`，`options`：`seed`、`side0Mode/side1Mode`（`DirectorMode`）、`side0Db/side1Db`（玩家侧可用墨玉强化字库，敌方基准）、`arenaDefenseUnits`、`side0BonusStartingInk`、`includeExpansion`、`enableRescueFreeze`。

- **固定步长**：`step(dtMs)` 在 COMBAT 内以 `tickMs`（100 ms）累加步进；PREP 只倒计时。
- **种子 RNG**：内部 32 位状态自增混洗，**同 `seed` + 同操作序列 ⇒ 同结果**；core 内禁用 `Math.random`/`Date.now` 参与结算（`seed` 缺省才取 `Date.now`）。
- **低 GC**：`MAX_UNITS=64` 单位槽与 `MAX_EVENTS=256` 事件槽预分配；战斗 Tick 内不创建对象，事件经 `drainEvents(consumer)` 零分配消费（每帧必须 drain，防事件环溢出）。

### 2. 阶段机

```mermaid
stateDiagram-v2
    [*] --> PREP
    PREP --> COMBAT: 倒计时结束 / skipPrepAndStartCombat
    COMBAT --> PREP: 波次结束且 wave<5
    COMBAT --> COMBAT: 第5波后进入加时死斗(≤16s)
    COMBAT --> RESCUE_FREEZE: 玩家将死且未用护印
    RESCUE_FREEZE --> COMBAT: triggerPaperweightRescue
    RESCUE_FREEZE --> FINISHED: declineRescue
    COMBAT --> FINISHED: 主帅血归零 / 加时结束按血量判胜
```

`RESCUE_FREEZE` 期间 `step` 不推进；主帅锁 1 血并发 `RESCUE_PROMPT` 事件。

### 3. 公共 API 分组

| 分组 | 方法 |
| --- | --- |
| 玩家交互 | `drawRootToBench`（耗 1 墨）、`mergeBenchSlots`、`deployFromBench`（免费）、`canCastSpellMeaningfully`、`skipPrepAndStartCombat` |
| 广告奖励 | `grantOmniInk`（单局 ≤2）、`expandBenchViaAd`（→7 格 + 2 墨）、`triggerPaperweightRescue`、`declineRescue` |
| 查询/调试 | `getEnemyWaveForecast`、`getActiveUnits`、`spawnUnitDirect`、`getWordConfig`、`setRescueFreezeEnabled` |
| 事件 | `SimEventType`（13 种：阶段变更、砚台更新、单位生成/移动/攻击/受伤/治疗/阵亡、施法、主帅受伤、救赎提示、镇纸砸落、比赛结束），`SimEvent` 复用结构 |

### 4. 行为不变量

- 第 5 波未分胜负 ⇒ 加时（`OVERTIME_MAX_MS=16000`），结束按主帅血、同血比场上总血判胜。
- 守擂分波（`arenaDefenseUnits`）：分 2 波部署，第 1 波墨力 ≤20、余者第 2 波压轴增援，驻场增益见商业化文档。
- 法术目标选择：手动玩家优先尊重拖入列，无目标时智能兜底或转伤主帅；**焚**仅在半径内有敌时才引爆己方木阵。
- AI 导演（`DirectorMode`）只在 AI 侧运行：备战期抽字/合字/驻场布阵，开战后按节奏施法（设计意图见 GDD）。

## 五、程序化水墨渲染与 Game Juice

**零角色精灵图**：使用 `tools/subset_font.py`（fonttools `pyftsubset` 思路）把商用免费书法字体（需上线前核验 OFL 1.1 等授权）裁成仅含 UI 与战斗用字的极小 TTF 子集（默认输出 `assets/main_bundle/fonts/subset_calligraphy.ttf`，目标 100～160 KB；字体文件不入库，需本地生成）。角色即文字 + Tween 形变：

| 场景 | 程序化动画 |
| --- | --- |
| 待机 | 正弦微幅呼吸缩放 Scale 0.96～1.04 |
| 攻击 | 后仰蓄力 0.08 s（倾斜 −12°）→ 极速前冲（ScaleX 1.25）→ 命中 40 ms 顿帧（Hitstop）+ 4～6 颗墨粒子 + 屏震 3 px |
| 阵亡 | 汉字拆回两个半透明偏旁碎片向两侧旋转散落，渐隐为宣纸上的浅灰墨迹（渲染到静态 RenderTexture 底图，战场越打越像狂草字帖） |

落地于 `InkTileNode.ts`（挤压拉伸/金边虚影/拆字碎片）、`JuiceManager.ts`（顿帧、震屏、留墨底图、`getSimDeltaMs`）、`InkVfxPlayer.ts`（帧动画）、`SoundJuiceService.ts`（WebAudio 五声音阶连合升调的程序化音效）。

## 六、首包体积预算（4 MB 硬红线）

| 资源 | 位置 | 预算 | 措施 |
| --- | --- | --- | --- |
| Cocos 2D 裁剪内核 | 主包 | 1.4～1.7 MB | 项目设置剔除 3D 渲染/物理、Spine、TiledMap、VideoPlayer |
| TS 业务代码 + JSON 表 | 主包 | 0.3～0.45 MB | 构建混淆压缩；配方与关卡配置纯 JSON |
| 子集字体 + 首屏 UI 图集 | 主包 | 0.5～0.7 MB | 宣纸 256×256 无缝平铺 + 合图 AutoAtlas |
| 核心打击短音效（约 5 个） | 主包 | 0.25～0.35 MB | 连消靠代码 pitch 阶梯升调复用 |
| **首包合计** | 主包 | **约 2.45～3.2 MB** | 稳居 4 MB 红线内，冷启动约 1.5～2.5 s |
| BGM、图鉴大图、高阶特效、语音 | 远程 CDN 包 | 6～12 MB | 配置为远程包，首局引导期间后台预加载 |

资源实况（以 `du` 为准，2027-01-01）：`main_bundle` ≈ 0.9 MB（textures 412 KB、vfx 472 KB、words.json 21 KB），`remote_bundle` ≈ 1.5 MB（marketing 860 KB、vfx 532 KB、voices 160 KB）。当前主包未含字体与引擎内核，正式构建后须重新核对 <3.5 MB 内控线。

## 七、平衡与工具契约

- `tools/monte_carlo_sim.ts` 直接导入 core 层，`npm run sim` / `sim:10k`（10,000 局、`--seed=2027`）/ `sim:gate0`（`--advanced` 进阶评测）；改 `words.json` 数值后必须复跑。超模告警：二阶非镜像胜率 >62%、三阶 >68%。
- 字体工具用法：`python3 tools/subset_font.py --font <字体.ttf>`（依赖 `pip install fonttools`）。
- 质量门：`npm run typecheck` 与 `npm test`（Vitest：battle_sim 17、synthesis_and_config 5、web_profile_security 3、monte_carlo_regression 1）。

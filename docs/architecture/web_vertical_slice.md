---
id: architecture-web_vertical_slice
title: Web 垂直切片架构（模块、BattleSim 对接、本地存档与安全）
category: architecture
status: active
last_verified: 2027-01-01
when_to_read:
  - 修改或排查浏览器可玩版本（web/ 目录）的行为时
  - 理解 Web 端如何驱动 BattleSim、消费 SimEvent 并渲染时
  - 修改 WebProfileService 存档、墨玉经济、图鉴解锁或设擂校验规则时
  - 新增资源预加载、主题、静音或运行/构建 Web 版本时
keywords: [web, vite, BattleSim, WebProfileService, localStorage, arena, codex, theme, 垂直切片, 存档, 设擂斗字, 图鉴]
ssot_for: Web 垂直切片模块划分、与 BattleSim 接线、WebProfileService 数据模型与安全校验、资源预加载、主题静音与构建命令
---

# Web 垂直切片架构

> **结论**：`web/` 是**无框架** Vite + TS 浏览器版本——`InkWordDuelWebApp`（[main.ts](../../web/src/main.ts)）直接驱动共享确定性核 [BattleSim.ts](../../assets/scripts/core/BattleSim.ts)，以 `rAF` 推进、`<canvas>` + DOM 渲染；外围循环（墨玉/段位/兵谱/设擂）由 [profile.ts](../../web/src/profile.ts) 基于 `localStorage` 实现。**存档为客户端信任，唯一外部输入（`?arena=`）经白名单严格校验。**

## 一、模块划分

| 文件 | 职责 |
| --- | --- |
| [web/index.html](../../web/index.html) | 静态骨架：首页、图鉴、设擂、战斗（HUD/`#battle-canvas`/`#bench-tray`）、模态、调试抽屉 |
| [web/src/main.ts](../../web/src/main.ts) | `InkWordDuelWebApp`：屏切、生命周期、主循环、`SimEvent` 表现、拖拽、Canvas 渲染、引导、主题 |
| [web/src/profile.ts](../../web/src/profile.ts) | `WebProfileService` + 图鉴展示辅助（`describeWordTacticalDetail`、`getWordArenaInkCost`、`computeUtf8ByteLength`） |
| [web/src/assets.ts](../../web/src/assets.ts) | 静态导入贴图/8 套 VFX 图集/14 句配音；`WebAssetPreloader`；`resolveWebVfxForWord` |
| [web/src/sound.ts](../../web/src/sound.ts) | `WebInkSoundEngine`（详见 [程序化音效设计](../design/procedural_audio_design.md)） |
| [web/src/styles.css](../../web/src/styles.css) | 样式与 `:root[data-theme="light"\|"dark"]` 双主题 |
| [vite.config.ts](../../vite.config.ts) | 构建配置，见第二章 |

```mermaid
flowchart TD
  HTML[index.html] --> APP[main.ts InkWordDuelWebApp]
  APP -->|step / drainEvents / 指令| SIM[BattleSim 共享核]
  APP --> PROF[profile.ts]
  APP --> SND[sound.ts]
  APP --> AST[assets.ts]
  PROF --> LS[(localStorage)]
  APP --> CFG[(words.json)]
  SIM --> CFG
  AST --> ART[(静态资源)]
```

## 二、构建与运行

```bash
npm install
npm run dev          # vite --port 5173
npm run build:web    # 产物输出到 dist-web/（已 gitignore）
npm run preview:web  # vite preview --port 4173
npm run typecheck    # tsc --noEmit（含 web/src、assets/scripts、tools、tests）
npm test             # vitest run（含 web_profile_security）
```

[vite.config.ts](../../vite.config.ts)：`root=web/`、`publicDir=false`、`server.fs.allow` 放开仓库根、`build.outDir=dist-web`；别名 `@core`/`@configs`/`@assets` 已配置但当前源码仍用相对路径。

## 三、与 BattleSim 的对接

### 3.1 构造与对局类型

| 类型 | side1 模式 | 种子 | 字库 | 选项 | 结算 |
| --- | --- | --- | --- | --- | --- |
| `TUTORIAL` 15s 演武 | `MANUAL_PLAYER` | `2027001` | 基准 | 关护印；`bench=['火','火']`、`ink=0`、敌帅 320、直召【刀】110 血 | 不计场次，标引导完成，初 80 墨玉 |
| `CAMPAIGN` 主线 | 1 关 `STAGE1_EASY_AI`；%3==0 `STAGE3_NEAR_MISS_AI`；余 `NORMAL_AI` | `(now ^ stage×7919)>>>0` | side0 强化，side1 基准 | `enableRescueFreeze=shouldEnableRescuePopup()` | 胜 +30/败 +10 入待领池；打最高关胜则关+1 |
| `ARENA_CHALLENGE` | `MANUAL_PLAYER` | `now>>>0` | 同上 | `arenaDefenseUnits:payload.u`、`side0BonusStartingInk:2` | 胜 +75/败 +12，不推主线关 |
| `ARENA_SELF_TEST` | `MANUAL_PLAYER` | `now>>>0` | 同上 | 同上，**关护印** | 零奖励零进度 |

### 3.2 主循环契约

`frameLoop` 仅 `activeScreen==='BATTLE'` 推进：dt 钳制 `[1, 50]ms` → `step(dt×1000×speedMult)`；**暂停条件**：顿帧窗口、教学等待、万能墨滴择字气泡、`FINISHED`。每次 `step`/指令后必须 `drainEvents(handleSimEvent)`；之后更新粒子 → `renderCanvas()` → `refreshHud()` → 引导箭头。

### 3.3 玩家指令

| 操作 | 调用 |
| --- | --- |
| 抽字 | `drawRootToBench(0)` |
| 合字 | `synth.getMergeCandidates(a,b)`：1 候选直合，≥2（如 林+★）弹二选一气泡后再 `mergeBenchSlots(0, from, to, resultId)` |
| 落子/施法 | `canCastSpellMeaningfully(0, wordId)`（无效弹回不吞牌）→ `deployFromBench(0, slot, col, y)`；兵种 y 钳 `[0.55, 2.35]` |
| 跳过备战 | `skipPrepAndStartCombat()` |
| 模拟激励 | `grantOmniInk(0)`（上限 2）；`expandBenchViaAd(0, 7, 2)` |
| 护印 | `triggerPaperweightRescue(0)` / `declineRescue(0)` |

Pointer Events 拖拽：吸附 56px；位移 <9px 视点选；非法弹回 + 木鱼音。

### 3.4 SimEvent → 表现摘要

| 事件 | 表现 |
| --- | --- |
| `PHASE_CHANGED` | 刷砚台；播开战/死斗横幅 + 盖印音 |
| `UNIT_SPAWNED` | 墨滴 + 弹出；【坐/垚】砸地特效；己方三阶播配音 |
| `UNIT_ATTACK` | 刀光（【晶】棱镜激光）+ 顿帧 34/52ms + 震屏 + 音 |
| `UNIT_DAMAGED/HEALED/DIED` | 飘字(伤≥6)/闪白；阵亡拆偏旁 + 擦纸音 |
| `SPELL_CAST` | 法术圈 + `resolveWebVfxForWord`（【焱】三列陨火）+ 横幅 + 配音 |
| `COMMANDER_DAMAGED`/`RESCUE_PROMPT` | 震屏 + 飘字（加时“天火”）/ 顿帧 + 护印模态 |
| `PAPERWEIGHT_SLAM`/`MATCH_ENDED` | 全屏冲击波+镇纸砸落+配音 / `showSettlement` |

## 四、WebProfileService：存档与安全

### 4.1 存储键与模型

| 键（`localStorage`） | 内容 |
| --- | --- |
| `ink_word_duel_web_stage_v1` | 主线关数（≥1） |
| `ink_word_duel_web_tut_v1` | 引导标记 `'1'` |
| `ink_word_duel_web_profile_v1` | `WebPersistedProfile` JSON |
| `ink_word_duel_theme_v1` | 主题 `light`/`dark` |

与 Cocos 键**互相独立**。`WebPersistedProfile` 含 `inkJade`、`pendingSettlementJade`、`lastDailyStipendDate`、`activeDays`（近 30 天）、`playedMatches`、`discoveredWords`、`claimedRubbingRewards`、`wordLevels`、`savedDefenseUnits`。新档 80 墨玉、点亮炎/林、守擂林/土/口（12 墨）。

### 4.2 经济与解锁（以 `profile.ts` 为准）

| 规则 | 数值 / 公式 |
| --- | --- |
| 对局奖励 | 主线胜 30/败 10；破擂胜 75/败 12；自测/引导 0；均入待领池 |
| 每日俸禄 | 每日首次 +50 |
| 视频倍率 | `min(3.0, 1.5 + (活跃天−1)×0.25)`（模拟入口） |
| 初见拓印 | 首次 +35 墨玉 |
| 图鉴解锁 | 炎/林初始点亮；其余每 3 关点亮 1 个；实战合出即点亮 |
| 研习升阶 | ≤10 阶，+8%/级；费 `35×tier + 当前阶×30`；仅 `SCALABLE_FLAT_*` 白名单缩放 |
| 新手保护 | ≥3 局正式战后才开濒死强弹窗 |
| 段位头衔 | <4 初执墨客、<10 拆字校尉、<20 破阵参军、<35 翰林督帅、其后一字宗师 |

### 4.3 安全策略与已知边界

| 威胁 | 防护 |
| --- | --- |
| 刷关/刷墨玉 | 自测 0 奖励不推关；破擂不推主线仅 +75/+12 |
| 早期强弹窗 | ≥3 局保护 |
| 图鉴错位 | `getMilestoneUnlockStage` 与 `syncAndGetUnlockedSynthesized` 共用跳过规则（从=第 3 关、森=第 12 关） |
| **`?arena=` 篡改** | `parseAndValidateArenaQuery`：UTF-8 ≤500B；`v===1`；1–5 单位；字存在且 `spawnCount>0`（禁法术字）；墨力 ≤30（3/6/10）；列 0..2；Y 钳 `[3.2, 4.3]`；同格去重；擂主名 ≤8 字；关数 1..999；异常返 `null` |

单测 [web_profile_security.test.ts](../../tests/web_profile_security.test.ts) 3 项覆盖：不跳关/保护、里程碑一致、URL 钳制与拒非法。边界：纯客户端信任、无 JSON schema 校验、依赖本地时钟、`touchTodayActive` 直写盘。

## 五、资源预加载

`assets.ts` 静态 `import` 贴图、8 套 `*_sheet.webp`（4 核心 + 4 远程）与 14 句 mp3，不走 Cocos Bundle。`WebAssetPreloader` 构造时注入 18 个 `--art-*` CSS 变量并预载 4 字块框 + 8 VFX 图集；未就绪字块回退程序化绘制、VFX 跳过不阻塞。**配音不预加载**（首播才建 `Audio`）。

## 六、首页 / 兵谱 / 设擂

- **首页大营**：段位/关数/墨玉/倍率、待领横幅、主线与设擂入口、图鉴入口；未教学直进演武，带合法 `?arena=` 弹战书。
- **千字兵谱**：10 字根条 + 30 合成字五列网格 + 详情卡（配方/阶位/徽章/缩放后数值/拓印与升阶）。
- **设擂斗字**：2×3 格（后 y=4.15/前 y=3.35），≤5 位 ≤30 墨，超限弹回；支持**自我验阵**与**分享战书**。

## 七、主题、静音与跨端关系

- **主题**：读 `ink_word_duel_theme_v1`，无值跟系统 `prefers-color-scheme`，写 `dataset.theme`。
- **静音**：同步双按钮，**不持久化**；手势入口先 `sound.unlock()`。
- **跨端**：与 Cocos 共用 `BattleSim` 与 `words.json`；表现层、存档与音效独立实现。

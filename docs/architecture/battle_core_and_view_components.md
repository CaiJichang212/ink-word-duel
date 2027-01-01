---
id: architecture-battle_core_and_view_components
title: 战斗确定性核心与视图组件契约
category: architecture
status: active
last_verified: 2027-01-01
when_to_read:
  - 修改 BattleSim 阶段机、事件、零 GC、Overtime、Omni-ink、镇纸护印、法术校验时
  - 新增/调整 JuiceManager、InkTileNode、InkVfxPlayer、InkAssetManifest、SoundJuiceService 时
  - 排查帧循环、顿帧、事件丢失、特效/语音冷却或首包体积时
keywords: [BattleSim, deterministic, SimEvent, drainEvents, Overtime, Omni-ink, paperweight rescue, JuiceManager, InkTileNode, InkVfxPlayer, InkAssetManifest, SoundJuiceService, hitstop, NodePool, 确定性, 零GC, 视图组件]
ssot_for: BattleSim 纯逻辑核的分层/阶段机/事件与接口契约/零 GC 约束，及 Cocos 视图五组件的职责、清单与性能约束
---

# 战斗确定性核心与视图组件契约

> **结论**：战斗逻辑全收敛于**零 `cc` 依赖**的纯 TS 核 [BattleSim.ts](../../assets/scripts/core/BattleSim.ts)（100ms 固定 Tick、种子化 PRNG、预分配 64 单位 + 256 事件槽）。Cocos 视图层仅「推时钟 → 排空事件 → 播表现」，同一核被 Cocos、Web、Vitest 与蒙特卡洛共用；打击感全在 `view/*` 内，绝不反写核状态。数值以 `words.json` 与源码为准。

## 1. 分层与依赖方向

```mermaid
flowchart LR
  WJ["words.json"] --> SIM["core/BattleSim.ts"]
  SIM -->|"drainEvents"| CTRL["BattleSceneController"]
  CTRL -->|"step(simDtMs)"| SIM
  CTRL --> TILE["InkTileNode"]
  CTRL --> JUICE["JuiceManager"]
  JUICE --> VFX["InkVfxPlayer"]
  JUICE --> SND["SoundJuiceService"]
  VFX --> AM["InkAssetManifest"]
  SND --> AM
  SIM -.同核.-> WEB["web/src/main.ts"]
  SIM -.-> TEST["tests/ · monte_carlo_sim.ts"]
```

| 约束 | 说明 |
| :--- | :--- |
| 单向依赖 | `core/` 禁 import `cc`；`view/` 只读核公开字段并调玩家接口，不改 `sides/unitPool`（教学脚本例外，见 [cocos_scene_setup.md](./cocos_scene_setup.md)） |
| 多端同核 | `web/src/main.ts`、`tests/*.test.ts`、`tools/monte_carlo_sim.ts` 共用 `BattleSim.ts`，改动须过 `npm run typecheck && npm test` |
| 数据驱动 | 来自 [words.json](../../assets/main_bundle/configs/words.json)：10 字根 + 30 合成字 + 30 配方；`optionalExpansion` 默认关闭（`includeExpansion` 开启） |

## 2. BattleSim 确定性核心

### 2.1 确定性与零 GC 不变量

- **固定步长**：`step(dtMs)` 在 `COMBAT` 内按 `tickMs`（100ms）累加推进；`PREP` 仅递减倒计时。
- **种子化 PRNG**：`nextRandom()`（mulberry32，状态 `rngState` 由 `seed` 决定）；抽字/天降神字/暴击禁 `Math.random()`（视图粒子除外）。
- **预分配**：构造期分配 `MAX_UNITS=64`、`MAX_EVENTS=256`；`rebuildScratchSlices()` 单遍归类单位与光环，Tick 内零 `.filter/.sort/.splice`（`getActiveUnits()` 仅调试用，禁热路径）。
- **事件缓冲**：非环形顺序缓冲，`drainEvents(cb)` 回调后清零；**单帧超 256 条静默丢弃**。控制器须每帧且在每次玩家接口调用后立即再排空一次。
- **双侧字库**：`side0Db`/`side1Db` 独立（玩家侧可带墨玉强化，敌方保持基准表）；`synth` 以基准 DB 构建。

### 2.2 构造选项与模式

| 选项 | 作用 |
| :--- | :--- |
| `seed` | 同种子 + 同输入 ⇒ 同结果 |
| `side0Mode`/`side1Mode` | `MANUAL_PLAYER`、`STAGE1_EASY_AI`（墨水 −2/−1）、`NORMAL_AI`、`STAGE3_NEAR_MISS_AI`（第 3/4 波 +1 墨制造近失） |
| `arenaDefenseUnits` | 守擂残阵：分 2 波自动入场（首波 ≤20 墨，余者第 2 波压轴增援）；建筑 1.45×血/1.35×攻、兵 1.12×/1.05× |
| `side0BonusStartingInk` | 玩家首波额外墨水（擂台传 2） |
| `enableRescueFreeze` | 濒死 1 血定格（前 3 局关，`setRescueFreezeEnabled` 可切换） |
| `includeExpansion` | 并入 `optionalExpansion` |

AI 在 `PREP` 完成抽/合/布阵；**奇术与诡道留到 `COMBAT` 择机释放**（首轮按波次奇偶错开 900/1200ms）。

### 2.3 阶段机与 Overtime 突然死亡

```mermaid
stateDiagram-v2
  [*] --> PREP
  PREP --> COMBAT: 倒计时归零 / skipPrepAndStartCombat
  COMBAT --> PREP: 波次结束且 < maxWaves
  COMBAT --> COMBAT: maxWaves 到时无胜负 → Overtime
  COMBAT --> RESCUE_FREEZE: 玩家致死且未护印
  RESCUE_FREEZE --> COMBAT: triggerPaperweightRescue
  RESCUE_FREEZE --> FINISHED: declineRescue
  COMBAT --> FINISHED: 将印碎裂 / Overtime 超时裁决
```

- **常规局**：5 波、备战 10s、交锋 12s、主帅 1500、砚台 5 格、首波 6 墨/后续 +5（以 words.json 为准）。
- **Overtime**：第 5 波到时未分胜负 ⇒ `enterOvertimeSuddenDeath()`：`isOvertime=true`、`OVERTIME_MAX_MS=16000`、双方各 +2 墨；天火灼烧将印（0–5s 95/s、5–10s 170/s、10s+ 280/s，先结低血侧）；全军攻/移速/技能计时 ×1.65；`INK_GENERATOR` 停摆；按 60 点阈值节流发 `COMMANDER_DAMAGED`。加时内濒死**同样触发护印定格**；超时走 `resolveMatchByRemainingHp`（比将印血→场上总血→平局玩家胜）。`getEnemyWaveForecast()` 在加时返回死斗文案（仅 Web 端展示）。
- **出口**：唯一 `finishMatch(winner)` ⇒ `FINISHED` + `MATCH_ENDED`。

### 2.4 玩家与激励视频接口

| 接口 | 契约 |
| :--- | :--- |
| `drawRootToBench(side)` | 耗 1 墨抽 1 字根；失败返回 `null` |
| `mergeBenchSlots(side, from, to, preferred?)` | 1+1 合字占 `to` 移 `from`；`preferred` 指定 ★ 多分支 |
| `deployFromBench(side, slot, col, customY?)` | 落子/即发法术；★ 不可直接落子；col 钳 `[0, cols-1]` |
| `canCastSpellMeaningfully(side, word)` | 无目标纯增益/单控牌（`SINGLE_HEAL_CLEANSE`/`SINGLE_SUN_BLESS`/`MINI_RALLY`/`TEAM_SHIELD`/`SEAL_SINGLE`/`ROOT_AOE`）返回 `{ok:false, reason}`；视图须先校验弹回防吞牌 |
| `grantOmniInk(side, ignoreLimit?)` | 【神来之笔】发 ★；上限 `MAX_OMNI_PER_MATCH=2`，满槽临时 +1 格 |
| `expandBenchViaAd(side, cap=7, ink=2)` | 【扩充砚台】升至 7 格并赠 2 墨 |
| `triggerPaperweightRescue(side)` | 【镇纸护印】回血 50% 恢复 `COMBAT`；震退眩晕全场敌 2s+140 真伤；天降 `DIVINE_TIER3_POOL` 三阶神字（满则 +1 格），发 `PAPERWEIGHT_SLAM` |
| `declineRescue(side)` | 放弃护印直接判负 |
| `skipPrepAndStartCombat()` | 仅 `PREP` 有效 |
| `spawnUnitDirect(...)` | 教学/测试直接召唤，绕过砚台与墨水 |

**护印定格**：`MANUAL_PLAYER` 侧首次将印 ≤0 且未 `rescueUsed` 且启用定格时，锁 1 血进 `RESCUE_FREEZE` 发 `RESCUE_PROMPT` 并暂停 `step`（每局每侧一次）。

### 2.5 Omni-ink（★）合成分支

`SynthesisEngine` O(1) Map 查询：`tryMerge` / `getMergeCandidates` / `getOmniMergeCandidates` / `getHighlightPreviews`。
- ★ **仅配 1 阶字根/一阶伙伴**（防 1 阶直跳 3 阶）；★+★ 无效。
- 多分支（如 林→焚/森，从→众/坐）按阶位降序、焚/焱/晶 优先；无 `preferred` 取 `omniBestUpgrade`。
- **视图差异**：Cocos `InkTileNode` 仅展示首选分支；多分支选择 UI 仅 Web 端实现。

### 2.6 SimEvent 事件契约

统一结构 `{type, side, uid, targetUid, wordId, col, y, value, extra}`，内存复用，**消费者禁持引用**。

| 事件 | 语义 |
| :--- | :--- |
| `PHASE_CHANGED` | `value`=阶段，`extra`=波次（Overtime 入口=`maxWaves+1`） |
| `BENCH_UPDATED` | `extra`：0 抽 / 1 合 / 2 落 / 3 ★ / 4 扩容；`value`=墨水 |
| `UNIT_SPAWNED` / `UNIT_MOVED` | 生成（`value`=满血，`extra`=阶）/ 更新插值目标 |
| `UNIT_ATTACK` | `uid`→`targetUid`，`value`=伤，`extra=1` 轰敌帅 |
| `UNIT_DAMAGED` / `UNIT_HEALED` | `value`=变化量，`extra`=余血 |
| `UNIT_DIED` | 视图据 `decomposeInto` 拆字拓印 |
| `SPELL_CAST` | 奇术/诡道落点（`col`/`y`） |
| `COMMANDER_DAMAGED` | `side`=受击方，`value`=伤，`extra`=余血 |
| `RESCUE_PROMPT` / `PAPERWEIGHT_SLAM` | 护印弹窗 / 镇纸砸落（`wordId`=神字） |
| `MATCH_ENDED` | `side`=胜者，`value`/`extra`=双方将印 |

### 2.7 测试与回归

`tests/battle_sim.test.ts`（17 项）覆盖阶段机、合成、法术、审计与 Overtime 护印；`tests/monte_carlo_regression.test.ts` 固定种子回归。改核必跑 `npm run typecheck && npm test`。

## 3. 视图组件职责

### 3.1 JuiceManager（[源码](../../assets/scripts/view/JuiceManager.ts)）

单例（`JuiceManager.instance`）调度打击感：
- **顿帧防断触**：不调 `director.pause()`，以 `performance.now()` 记 `hitstopEndRealMs`，`getSimDeltaMs(dt)` 返回 0 冻结核而 UI 保持 60FPS。默认 40ms/重击 65ms，合字 28/55ms，护印 110ms，镇纸 85ms。
- **阻尼震屏**：作用于 `shakeTarget`，常规 3px/0.1s，大招/镇纸 10~12px/0.3s；强覆盖弱。
- **粒子与残墨**：`NodePool` 预热 24 颗水墨/朱砂点；残墨上限 `MAX_PAPER_STAINS=48`（复用最旧节点）。
- **连合升调**：`nextComboPitch()` 4s 内每次 +0.07 封顶 +0.56，配合五声音阶。
- 聚合入口：`playHitImpact`、`playCinnabarMergeBurst`、`playBrushSlashVfx`、`playSpellVfx`、`playPaperweightSlamVfx`、`playVfx`。

### 3.2 InkTileNode（[源码](../../assets/scripts/view/InkTileNode.ts)）

`setup({wordId, zone, slotIndex, draggable, synth, lookup, onMerge, onBoardDrop})`：
- **拾起即点亮**：`synth.getHighlightPreviews(held)` O(1) 查找 `activeTiles` 画呼吸金边+虚影角标；SNAP 半径 76px。
- **松手三分支**：命中高亮 ⇒ `onMerge`（朱砂盖印 1.65→0.88→1.0×）；否则非 ★ 试 `onBoardDrop`；再否则 `backOut` 弹性归位。
- **棋盘隔离**：棋盘单位改为 `BOARD_<汉字>` 阻断预览，**阵亡拆字前须还原**。
- 动作：`playAttackStrike`（−12°→前冲 ScaleX 1.25→刀光+顿帧）、`playDeathDecompose`（按 `decomposeInto` 飞散拓印）、`playIdleBreath`、`refreshArtSkin`。★ 显「墨」、朱砂红。

### 3.3 InkVfxPlayer（[源码](../../assets/scripts/view/InkVfxPlayer.ts)）

`SpriteFrame[]` 序列帧播放器：`NodePool`（初始 12）+ `InkVfxClipRunner` 自驱动，**不受 Hitstop 冻结**。`resolveVfxForWord` 字 ID 优先、`effectKey` 兜底；未缓存返回 `false` 并后台加载。支持 `scale/rotationDeg/targetLayer/opacity/fpsOverride/loopOverride/onComplete`。

### 3.4 InkAssetManifest / InkAssetService（[源码](../../assets/scripts/view/InkAssetManifest.ts)）

类型化清单 + 静态缓存，加载失败降级 `null`（零未捕获异常）：

| 清单 | 内容 | 分包 |
| :--- | :--- | :--- |
| `INK_TEXTURE_MANIFEST`（20 键） | 3 场景底图 + 14 透明 UI/道具 | 17 张 `main_bundle`；3 渠道图 `remote_bundle` |
| `INK_VFX_MANIFEST`（8 套×12 帧，12~18fps） | 首局 4 套：`merge_cinnabar`/`brush_slash`/`fire_pillar_yan`/`wood_detonate_fen` | 前 4 `main_bundle`；后 4（陨火/棱镜/镇纸/治愈）`remote_bundle` |
| `INK_VOICE_MANIFEST`（14 句） | 11 三阶神字 + `paperweight`/`victory`/`defeat` | 全 `remote_bundle` |

`preloadMainBundle()` / `preloadRemoteBundle()` 异步预热；`registerExternalSpriteFrame/VoiceClip` 支持手动覆盖；`applySpriteToNode` 保持 `UITransform` 尺寸。

### 3.5 SoundJuiceService（[源码](../../assets/scripts/view/SoundJuiceService.ts)）

Web Audio（`AudioContext` / `wx.createWebAudioContext`，抽象 `MiniWebAudioContext`）合成音效 + 可选三槽微样本；`ensureInstance()` 懒建 `addPersistRootNode` 常驻节点。
- **五声音阶**：`quantizeToPentatonic` 吸附 C5~A6。
- **并发与防抖**：合成最多 `MAX_CONCURRENT_VOICES=10` 路，按 `tag` 节流。
- **语音冷却**：单声道独占；`NORMAL` 同句 2.4s 不重、句间 <900ms 丢弃，未命中仅预热；`HIGH`（镇纸/大捷/惜败）跳过冷却且加载后补播。神字配音在己方上阵/施法瞬间触发。
- **静音与自愈**：键 `ink_word_duel_mute_v1`；`obeyMuteSwitch:false`；监听 `Game.EVENT_SHOW`/`wx/tt.onShow` 唤醒。设计意图见 [procedural_audio_design.md](../design/procedural_audio_design.md)。

## 4. 性能与体积约束

| 维度 | 约束 |
| :--- | :--- |
| 首包 | 4MB 预算；仅 4 套序列帧入首包，余者远程 |
| 战斗 Tick | 零临时分配；事件 ≤256/帧；单位 ≤64 |
| 对象池 | `tilePool`、`floatTextPool`、`dropletPool`(24)、VFX `pool`(12)；局末 `clearCurrentMatchViews` 回收 |
| 渲染 | 残墨 ≤48；单位 0.86 缩放；位置 `dt×15` 插值，攻击后 0.35s 锁插值 |
| 字体 | [subset_font.py](../../tools/subset_font.py) 子集化，默认预算 160KB，见 [cocos_scene_setup.md](./cocos_scene_setup.md) |

---
id: architecture-cocos_scene_setup
title: Cocos Creator 场景装配、联调速查与跨场景衔接
category: architecture
status: active
last_verified: 2027-01-01
when_to_read:
  - 在 Cocos Creator 3.8 新建/修复 Battle.scene、Home.scene，核对节点树与绑定时
  - 联调首局教学、镇纸护印、好友擂台、跨场景数据流或激励视频/分享钩子时
  - 新增 UI 汉字后同步 subset_font.py 字集并重跑子集化时
keywords: [Cocos Creator 3.8, Battle.scene, Home.scene, Inspector, BattleSceneController, HomeSceneController, PlayerProfileService, MatchLaunchContext, adProvider, arenaShareProvider, subset_font, CORE_UI_TEXT, 场景, 跨场景, 联调]
ssot_for: Battle.scene/Home.scene 节点树与绑定清单、双控制器运行时契约（帧循环/模式/跨场景/存储键/平台钩子）、联调速查与字体同步流程
---

# Cocos Creator 场景装配、联调速查与跨场景衔接

> **结论**：仓库仅入库脚本与资源，**`.scene`/`.prefab` 尚未入库**，须按本文在 Cocos Creator 3.8 手工装配（720×1280 竖屏，Fit Width）。控制器内置灰盒兜底，仅绑 `words.json` 即可跑通教学；主循环为「`JuiceManager.getSimDeltaMs` → `BattleSim.step` → `drainEvents`」；首页→战斗经 `PlayerProfileService.setPendingLaunch/consumePendingLaunch` 传参。新增绑定书法字体的汉字须同步 `tools/subset_font.py` 的 `CORE_UI_TEXT`。

## 1. 脚本与场景职责

| 场景 | 根控制器 | 源码 | 职责 |
| :--- | :--- | :--- | :--- |
| `Battle.scene` | `BattleSceneController` | [BattleSceneController.ts](../../assets/scripts/view/BattleSceneController.ts) | 生命周期、同步、事件分发、教学、激励视频、结算 |
| `Battle.scene` | `JuiceManager`（同 Canvas） | [JuiceManager.ts](../../assets/scripts/view/JuiceManager.ts) | 顿帧/震屏/残墨/粒子（见 [battle_core_and_view_components.md](./battle_core_and_view_components.md)） |
| `Home.scene` | `HomeSceneController` | [HomeSceneController.ts](../../assets/scripts/view/HomeSceneController.ts) | 双入口、千字兵谱、设擂、墨玉、战书；含 `PlayerProfileService` |

`InkTileNode`/`InkVfxPlayer`/`SoundJuiceService` 无需手摆（动态实例/自动挂载/常驻单例）。

## 2. Battle.scene

### 2.1 节点树（720×1280，Fit Width）

```text
Canvas (BattleSceneController + JuiceManager)
├── TopEnemyHud                  # EnemyHpLabel、EnemyHpBar、WaveStatusLabel
├── ShakeRoot                    # → JuiceManager.shakeTarget
│   ├── XuanPaperStainLayer      # → xuanPaperStainLayer
│   ├── BoardLayer (540×750)     # → boardLayer（3×5 棋盘，锚点 0.5/0.5）
│   └── FxTopLayer               # → fxTopLayer
├── BottomInkBenchArea           # AllyHpLabel、InkCountLabel
│   ├── BenchLayer (680×120)     # → benchLayer（锚点 0.5/0.5）
│   ├── BtnDrawInk               # → onClickDrawInkRoot
│   ├── BtnSkipPrep              # → onClickSkipPrep（绑 skipPrepBtnNode）
│   ├── BtnAdOmniInk             # → onClickAdOmniInk
│   └── BtnAdExpandBench         # → onClickAdExpandBench
├── OverlayGuideLayer            # → overlayGuideLayer
├── RescuePopupNode (默认隐藏)    # → rescuePopupNode
│   ├── BtnConfirmRescue         # → onClickConfirmPaperweightRescue
│   └── BtnDeclineRescue         # → onClickDeclinePaperweightRescue
└── SettlementPopupNode (默认隐藏)# → settlementPopupNode
    ├── SettlementStampLabel     # → settlementStampLabel
    └── BtnNextMatch             # → onClickNextMatch
```

### 2.2 Inspector 绑定清单

| 组件 | 必绑 | 可选（留空兜底） |
| :--- | :--- | :--- |
| `BattleSceneController` | `wordsJsonAsset`（[words.json](../../assets/main_bundle/configs/words.json)）、`boardLayer`、`benchLayer` | `tilePrefab`、`overlayGuideLayer`、HUD Label/Bar、`skipPrepBtnNode`、`rescuePopupNode`、`settlementPopupNode`、`settlementStampLabel`；皮肤 Sprite 槽（缺省按 Manifest 自动加载）；`forceFirstMatchTutorial` |
| `JuiceManager` | `shakeTarget`、`xuanPaperStainLayer`、`fxTopLayer`、`calligraphyFont` | `vfxPlayer`（自动挂 `fxTopLayer`） |
| 字块预制体（可选） | `InkTileNode`、`mainCharLabel`、`borderGraphics` | `frameSprite`/`highlightSprite`/`previewOverlay`/`previewLabel` |

Bundle 须与 [InkAssetManifest.ts](../../assets/scripts/view/InkAssetManifest.ts) 一致：`main_bundle`、`remote_bundle`。

### 2.3 运行时契约

- **帧循环**：`update(dt)`：① `getSimDeltaMs`（教学定格强制 0）→ `step`；② `drainEvents`；③ 位置插值（攻击后 0.35s 锁）；④ 刷新波次与教学虚线。玩家接口后须立即再 `drainEvents`。
- **事件映射**：`UNIT_SPAWNED` 建块（己方三阶播配音）；`UNIT_ATTACK` 挥砍；`UNIT_DIED` 还原纯字 ID 拆字；`SPELL_CAST` 飘字+序列帧；`COMMANDER_DAMAGED` 刷 HUD/震屏；`RESCUE_PROMPT` 110ms 顿帧+弹窗；`PAPERWEIGHT_SLAM` 镇纸砸落；`MATCH_ENDED` 结算。
- **坐标**：`col 0..2`、`y 0..5`（0 我底/2.5 河界/5 敌底），落点 24px 容差；兵/建筑钳制 `[0.45, 2.35]`，法术允许 `[0.35, 4.65]`。
- **落子保护**：先 `canCastSpellMeaningfully` 校验防吞牌；教学合字阶段禁提前上盘。
- **启动分流**：擂台上下文 ⇒ `startFriendArenaMatch`；未教学（`ink_word_duel_tut_v1≠1`）或 `forceFirstMatchTutorial` ⇒ `startTutorialMatch`；其余 ⇒ `startStandardMatch`。

| 模式 | 敌方 | 特点 |
| :--- | :--- | :--- |
| `TUTORIAL` | 剧本喂兵（`MANUAL_PLAYER`，敌帅 260），种子 20270101 | 15s 三拍：火+火→炎→木+木→林、火+林→焚→中路清屏 1.15s 大捷；禁护印；不计局数 |
| `CAMPAIGN` | 1 关 `STAGE1_EASY_AI`；%3==0 `STAGE3_NEAR_MISS_AI`；余 `NORMAL_AI` | 玩家侧强化 `side0Db`，敌方基准 `side1Db` |
| `ARENA_CHALLENGE` | `arenaDefenseUnits` 分波入场（无 AI 补兵） | 玩家首波 +2 墨 |

- **护印保护**：`ink_word_duel_matches_v1` ≥3 局才开 `enableRescueFreeze`。
- **激励视频钩子**：静态 `BattleSceneController.adProvider(placement)`（`OMNI_INK | EXPAND_BENCH | PAPERWEIGHT_RESCUE | SETTLE_MULTIPLIER`），返 `true` 发奖；缺省 0.35s 模拟发奖；`isAdRequestBusy` 防重入。
- **结算**：写 `_tut_v1`/`_matches_v1`；战役胜推 `_stage_v1`；墨玉 `depositBattleSettlementJade`（战役 胜 30/败 10，擂台 胜 75/败 12，教学 0）。

## 3. Home.scene

### 3.1 节点树（720×1280）

```text
Canvas (HomeSceneController)
├── TopScholarBar               # RankAndStageLabel、InkJadeBalanceLabel、DynamicMultiplierBadgeLabel
├── JadeClaimBannerNode         # BtnClaimNormal + BtnClaimAd
├── PrimaryDualEntries          # 合规区：居中并列双一级入口
│   ├── BtnPrimaryCampaign      # → onClickPrimaryCampaign
│   └── BtnPrimaryArenaSetup    # → onClickPrimaryArenaSetup
├── BtnOpenCodex                # → onClickOpenCodex
├── CodexPanelNode (隐藏)        # CodexGridContainer + 详情研习栏
├── ArenaSetupPanelNode (隐藏)   # ArenaGridContainer(3×2) + Palette + 分享/试打
└── IncomingChallengePopupNode  # BtnAccept / BtnDismiss
```

### 3.2 Inspector 绑定与事件

- **基础**：`wordsJsonAsset`、`calligraphyFont`、`battleSceneName`（默认 `Battle`，两场景均须入构建）。
- **HUD/面板**：`rankAndStageLabel`、`inkJadeBalanceLabel`、`dynamicMultiplierBadgeLabel`、`campaignBtnSubLabel`、`arenaBtnSubLabel`；可选皮肤 Sprite；`jadeClaimBannerNode`/`jadeClaimPreviewLabel`；`codexPanelNode`/`codexProgressLabel`/`codexProgressBar`/`codexGridContainer`(640×560)+详情控件；`arenaSetupPanelNode`/`arenaGridContainer`(520×300)/`arenaPaletteContainer`(640×180)/`arenaBudgetLabel`；`incomingChallengePopupNode`/`incomingChallengeDescLabel`。
- **Click Events**：`onClickClaimJadeNormal`、`onClickClaimJadeDynamicAd`、`onClickCloseCodex`、`onClickUpgradeSelectedWord`、`onClickClaimSelectedRubbingJade`、`onClickCloseArenaSetup`、`onClickSaveAndShareArena`、`onClickSelfTestArenaDraft`、`onClickAcceptIncomingChallenge`、`onClickDismissIncomingChallenge` 及 §3.1 主入口。缺预制体自动 Graphics 兜底。

### 3.3 养成与擂台规则

| 规则 | 现值（真源：`PlayerProfileService`） |
| :--- | :--- |
| 兵谱解锁 | 炎/林初始点亮；每 3 关按 `synthesized` 顺序解锁；实战合出即点亮；首次翻阅领 +35 墨玉 |
| 研习升阶 | 上限 10 级，每级 +8% 血/攻与**数值型**技能威力（百分比反伤/减攻不缩放）；仅作用于玩家侧 |
| 墨玉领取 | 待领池 + 每日首次 50 俸禄；视频倍率 1.5x 起每日 +0.25，7 日封顶 3.0x |
| 设擂斗字 | 30 墨力/≤5 字/3×2 格；1/2/3 阶=3/6/10 墨；`y` 钳制 3.2~4.3（后 4.15/前 3.35）；JSON `{v:1,n,s,u:[{w,c,y}]}` **UTF-8 ≤500B** |
| 好友战书 | `arena` 参数（`getLaunchOptionsSync().query` 或 `?arena=`）校验版本/字数/墨力/`spawnCount>0` 后弹窗；分享走 `arenaShareProvider` |

> 微信 IAA 好友互动激励门槛以提审当期官方公告为准。

## 4. 跨场景衔接与本地存储

```mermaid
sequenceDiagram
  participant H as HomeSceneController
  participant P as PlayerProfileService
  participant B as BattleSceneController
  H->>P: setPendingLaunch({mode, stageNumber, upgradedDb, arenaChallenge})
  H->>B: director.loadScene("Battle")
  B->>P: consumePendingLaunch() (一次性)
  B->>B: 擂台 / 教学 / 战役
  B->>P: recordBattleWordDiscovered / depositBattleSettlementJade
```

| 存储键 | 用途 |
| :--- | :--- |
| `ink_word_duel_stage_v1` | 战役关卡（Battle 写 / Home 读） |
| `ink_word_duel_profile_v1` | 墨玉、待领池、活跃日、图鉴、拓印、研习等级、守擂快照 |
| `ink_word_duel_tut_v1` / `_matches_v1` | 教学标记 / 正式局计数（护印阈值） |
| `ink_word_duel_mute_v1` | 静音偏好（`SoundJuiceService`） |

**已知缺口**：结算面板无返回首页按钮（仅注释 `director.loadScene('Home')`）；无 Overtime 专属 HUD（加时预告条仅 Web 端实现）；Cocos ★ 仅显首选分支。

## 5. 联调速查

1. **灰盒启动**：仅绑 `wordsJsonAsset` 与 `calligraphyFont` 即可跑 15s 教学（可勾 `forceFirstMatchTutorial`）。
2. **验护印**：`ink_word_duel_matches_v1` ≥3 后放任敌军推掉将印 → 锁 1/1500、110ms 顿帧弹窗 → 确认回 750、敌晕 2s+天降三阶神字。
3. **验 Overtime**：打满 5 波平局进 16s 天火死斗（基准见 Vitest 用例）。
4. **验擂台**：首页【自我验阵】或带 `?arena=` 冷启动。
5. **真机接入**：注入 `adProvider` 与 `arenaShareProvider`；改动后跑 `npm run typecheck && npm test`。

## 6. 书法字体与字集同步

- 下载免费商用（如 SIL OFL 1.1）毛笔 `.ttf` 放 `raw_assets/`，执行：

  ```bash
  pip install fonttools
  python3 tools/subset_font.py --font raw_assets/YourFreeCalligraphy.ttf
  ```

  产物 `assets/main_bundle/fonts/subset_calligraphy.ttf`（**尚未入库**）绑至两控制器与字块，同目录 `.manifest.json` 记字数/缺字。
- **字集来源**（[subset_font.py](../../tools/subset_font.py)）：`words.json` 全部 `id`/`tagLabel`/`decomposeInto`/配方三元 + `CORE_UI_TEXT`（首页/兵谱/设擂/状态/加时/印章）+ `ASCII_AND_SYMBOLS`；`--include-names` 才打入图鉴全名。
- **同步规则**：新增绑定书法字体的汉字须追加 `CORE_UI_TEXT` 重跑（现有养成/擂台字已含）。默认告警线 160KB（`--budget-kb`）；强制输出标准 TTF（兼容 `wx.loadFont`）。

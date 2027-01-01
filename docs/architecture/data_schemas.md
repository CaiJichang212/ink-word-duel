---
id: architecture-data_schemas
title: 数据表、资产清单与存档 Schema 契约
category: architecture
status: active
last_verified: 2027-01-01
when_to_read:
  - 修改 words.json 字库、配方或棋盘参数时
  - 增删 VFX/语音资产清单或调整 main_bundle / remote_bundle 边界时
  - 修改本地存档字段、【设擂斗字】?arena= 快照或安全校验时
  - 核对 WebP/MP3 规格、首包预算或 asset_qa_report.json 结构时
keywords: [JSON, schema, words.json, VFX, voices_manifest, localStorage, arena, profile, asset_qa_report, 数据契约, 存档, 资产清单]
ssot_for: 全仓 words.json、VFX/语音清单、玩家存档与设擂快照契约及资产质检报告 Schema
---

# 数据表、资产清单与存档 Schema 契约

> 核心结论：全仓数据以 `assets/main_bundle/configs/words.json`（10 母字根 + 30 合成字 + 30 配方，`困`/`沼` 已合入主库）、`InkAssetManifest.ts` / `web/src/assets.ts` 双分包清单、`localStorage` v1 存档与 ≤500B `?arena=` 快照、及 `raw_assets/asset_qa_report.json`（首包视觉 824.1 KB）为基准。关联：[战斗核心与视图组件](./battle_core_and_view_components.md)、[Web 垂直切片](./web_vertical_slice.md)、[Cocos 场景搭建](./cocos_scene_setup.md)。

---

## 1. 核心战斗字库（`words.json`）

真源：[words.json](../../assets/main_bundle/configs/words.json)；类型契约：[BattleSim.ts](../../assets/scripts/core/BattleSim.ts)；单测校验：[synthesis_and_config.test.ts](../../tests/synthesis_and_config.test.ts)。

### 1.1 顶层结构与 `boardSpec`

实际顶层为 6 键（非早期草案的 `baseRadicals`/`words`）：

| 顶层键 | 类型 | 现行值 / 契约说明 |
| :--- | :--- | :--- |
| `version` | `string` | `"1.1.0"` |
| `boardSpec` | `BoardSpec` | `cols=3, rows=5, tickMs=100, maxWaves=5, prepDurationMs=10000, waveDurationMs=12000, commanderHp=1500, inkBenchSize=5, startingInk=6, inkPerWave=5` |
| `roots` | `WordConfig[]` | 10 个 1 阶母字根（`人/木/火/水/土/刀/口/日/月/王`） |
| `synthesized` | `WordConfig[]` | 30 个 2/3 阶合成字（`困`/`沼` 已于 v1.1.0 合入主库） |
| `recipes` | `RecipeEntry[]` | 30 条无序配方，与 `synthesized` 1:1 映射 |
| `optionalExpansion` | `{ description?, words, recipes }` | 扩展槽；当前空槽（`words: []`, `recipes: []`） |

### 1.2 `WordConfig`、`SkillSpec` 与 `RecipeEntry`

| 结构 | 字段 | 类型 / 合法枚举 | 约束 |
| :--- | :--- | :--- | :--- |
| `WordConfig` | `id`, `name`, `tagLabel` | `string` | `id` 唯一单汉字；`tagLabel` 战术角标 |
| `WordConfig` | `tier` | `1 \| 2 \| 3` | 1=母字根，2=二阶，3=三阶 |
| `WordConfig` | `archetype` | `INFANTRY \| TANK \| SPELL \| TOWER \| TRICK` | 兵锋/守御/奇术/炮塔/诡道 |
| `WordConfig` | `armorType` | `LIGHT \| HEAVY \| STRUCTURE \| NONE` | 法术/诡道固定 `"NONE"` |
| `WordConfig` | `spawnCount`, `hp`, `atk` | `number` | 驻场 `spawnCount>=1, hp>0`；法术皆 `0` |
| `WordConfig` | `attackIntervalMs`, `moveSpeedCellsPerSec`, `rangeCells` | `number` | 建筑/法术移速 `0`；无普攻间隔 `0` |
| `WordConfig` | `decomposeInto` | `[string, string] \| null` | 1 阶 `null`；2/3 阶为双字元数组 |
| `SkillSpec` | `effectKey`, `value`, `durationMs`, `cooldownMs`, `radiusCells`, `extraParam` | `string` + 5 `number` | 无技能 `"NONE"` 其余 `0` |
| `RecipeEntry` | `partA`, `partB`, `resultId` | `string` | 无序输入字元与产出 ID |

```json
{
  "version": "1.1.0",
  "boardSpec": { "cols": 3, "rows": 5, "tickMs": 100, "maxWaves": 5, "prepDurationMs": 10000, "waveDurationMs": 12000, "commanderHp": 1500, "inkBenchSize": 5, "startingInk": 6, "inkPerWave": 5 },
  "roots": [{ "id": "木", "name": "木栅", "tier": 1, "archetype": "TANK", "tagLabel": "路障", "spawnCount": 1, "hp": 160, "atk": 0, "attackIntervalMs": 0, "moveSpeedCellsPerSec": 0, "rangeCells": 0, "armorType": "STRUCTURE", "decomposeInto": null, "skill": { "effectKey": "WOOD_BARRICADE", "value": 0, "durationMs": 0, "cooldownMs": 0, "radiusCells": 0, "extraParam": 0 } }],
  "synthesized": [{ "id": "困", "name": "木牢群缚", "tier": 2, "archetype": "TRICK", "tagLabel": "群定身", "spawnCount": 0, "hp": 0, "atk": 0, "attackIntervalMs": 0, "moveSpeedCellsPerSec": 0, "rangeCells": 0, "armorType": "NONE", "decomposeInto": ["木", "口"], "skill": { "effectKey": "ROOT_AOE", "value": 1, "durationMs": 4200, "cooldownMs": 0, "radiusCells": 1.6, "extraParam": 150 } }],
  "recipes": [{ "partA": "木", "partB": "口", "resultId": "困" }],
  "optionalExpansion": { "words": [], "recipes": [] }
}
```

### 1.3 校验不变量与扩展规则

- **40 字 / 30 配方闭环**：`roots`(10)+`synthesized`(30)=40 唯一 `id`；`recipes`(30) 的 `partA`/`partB` 及合成字 `decomposeInto` 均须在词库内，`resultId` 与 `synthesized` 1:1。
- **对称合成与 `★`（`OMNI_WORD_ID`）**：`SynthesisEngine` 按字典序建键，`tryMerge(A,B)===tryMerge(B,A)`；`★` 仅替 1 阶母字根（禁 1→3 跳阶，`★+★` 返 `null`），30 合成字均可通过 `getOmniMergeCandidates()` 到达。
- **扩展流程**：试验字先入 `optionalExpansion`，以 `includeExpansion: true` 或 `monte_carlo_sim.ts --include-expansion` 验证；转正后同步 [synthesis_and_config.test.ts](../../tests/synthesis_and_config.test.ts) 与 `tools/subset_font.py`。

---

## 2. VFX 与语音资产清单与双分包边界

Cocos 清单：[InkAssetManifest.ts](../../assets/scripts/view/InkAssetManifest.ts)；Web 映射：[assets.ts](../../web/src/assets.ts)；VFX 配置：`assets/{main,remote}_bundle/vfx/*.json`；语音清单：[voices_manifest.json](../../assets/remote_bundle/voices/voices_manifest.json)。

### 2.1 主包与远包边界矩阵

| 分包（`InkBundleName`） | 类别 | 数量 | 路径范围与用途 | 加载与降级 |
| :--- | :--- | :--- | :--- | :--- |
| `main_bundle` | 场景底图 | 3 | `textures/bg/{bg_xuan_paper_tile, bg_battle_scroll, bg_home_camp}` | `preloadMainBundle()` 首屏预热；`bg_xuan_paper_tile` `tiled` |
| `main_bundle` | 透明 UI | 14 | `textures/ui/{tile_frame_*, ui_*, prop_*, stamp_*}` | 同上 |
| `main_bundle` | 核心 VFX | 4 | `vfx/{merge_cinnabar, brush_slash, fire_pillar_yan, wood_detonate_fen}` | 首局 15s 引导与高频打击 |
| `remote_bundle` | 渠道包装 | 3 | `marketing/{share_arena_card, game_icon_512, splash_cover}` | 按需；Web 仅导入 `share_arena_card` |
| `remote_bundle` | 高阶 VFX | 4 | `vfx/{meteor_yanyan, prism_laser_jing, paperweight_slam, heal_cleanse_mu}` | `preloadRemoteBundle()` 后台静默预载 |
| `remote_bundle` | 吟诵配音 | 14 | `voices/voice_*.mp3`（11 三阶神字 + `paperweight/victory/defeat`） | 同上；灰盒安全降级 `null` |

双端差异：Cocos 按无扩展名 Bundle 路径加载，支持 Inspector 注入覆盖；Web `WebAssetPreloader` 静态导入 18 贴图、8 VFX、14 MP3，注入 `--art-*` CSS 变量并以 `resolveWebVfxForWord()` 路由特效。

### 2.2 VFX 序列帧配置（`vfx/*.json`）

8 份配置共用 12 字段（4×3=12 帧）：`name`（同 `InkVfxKey`）、`sheet`（`vfx_<name>_sheet.webp`）、`cols`(4)、`rows`(3)、`frameCount`(12)、`frameWidth`(160)、`frameHeight`（160，`fire_pillar_yan`/`prism_laser_jing` 为 240）、`fps`（12/15/16/18）、`loop`(`false`)、`blendMode`(`"NORMAL"`)、`bundle`(`main_bundle | remote_bundle`)、`hiresSheet`（`raw_assets/vfx_sheets_hires/*.png`）。`InkAssetService.loadVfxSheet()` 按实际纹理 `width/cols × height/rows` 均分切帧，兼容原图/压缩版替换。

```json
{
  "name": "fire_pillar_yan", "sheet": "vfx_fire_pillar_yan_sheet.webp",
  "cols": 4, "rows": 3, "frameCount": 12, "frameWidth": 160, "frameHeight": 240,
  "fps": 15, "loop": false, "blendMode": "NORMAL", "bundle": "main_bundle",
  "hiresSheet": "raw_assets/vfx_sheets_hires/vfx_fire_pillar_yan_sheet.png"
}
```

### 2.3 语音清单（`voices_manifest.json`）

顶层 14 元素数组（11 三阶神字 `众/坐/森/垚/焱/焚/淡/品/晶/昭/沼` + 3 系统播报 `paperweight/victory/defeat`），8 字段：`file`（`voice_*.mp3`）、`wordId`（同 `InkVoiceKey`）、`text`、`durationSec`（`0.864–1.800`）、`sizeBytes`（`5421–11037`）、`sampleRate`(`24000`)、`channels`(`1`)、`voiceModel`(`"gemini-native-tts:Charon(zh-CN)"`)。

---

## 3. 玩家存档与【设擂斗字】快照契约

Web 真源：[profile.ts](../../web/src/profile.ts)、[main.ts](../../web/src/main.ts)；安全单测：[web_profile_security.test.ts](../../tests/web_profile_security.test.ts)；Cocos 真源：[HomeSceneController.ts](../../assets/scripts/view/HomeSceneController.ts)、[BattleSceneController.ts](../../assets/scripts/view/BattleSceneController.ts)、[SoundJuiceService.ts](../../assets/scripts/view/SoundJuiceService.ts)。

### 3.1 `localStorage` 存储键全量清单

| 端 | Storage Key | 值格式 | 读写源 | 用途 |
| :--- | :--- | :--- | :--- | :--- |
| Cocos | `ink_word_duel_profile_v1` | JSON (`PersistedProfileData`) | `HomeSceneController.ts` | 墨玉、活跃日、图鉴、字阶、守擂阵 |
| Cocos | `ink_word_duel_stage_v1` | 整数串（`>=1`） | `Home/BattleSceneController.ts` | 当前闯关层数 |
| Cocos | `ink_word_duel_tut_v1` | `"1"` | `BattleSceneController.ts` | 15s 首局引导完成标记 |
| Cocos | `ink_word_duel_matches_v1` | 整数串（`>=0`） | `BattleSceneController.ts` | 正式对战局数（前 3 局保护） |
| Cocos | `ink_word_duel_mute_v1` | `"1"` / `"0"` | `SoundJuiceService.ts` | 全局静音 |
| Web | `ink_word_duel_web_profile_v1` | JSON (`WebPersistedProfile`) | `web/src/profile.ts` | Web 完整档案（内置 `playedMatches`） |
| Web | `ink_word_duel_web_stage_v1` | 整数串（`>=1`） | `web/src/profile.ts` | Web 当前闯关层数 |
| Web | `ink_word_duel_web_tut_v1` | `"1"` | `web/src/profile.ts` | Web 首局引导完成标记 |
| Web | `ink_word_duel_theme_v1` | `"light"` / `"dark"` | `web/src/main.ts` | 熟宣晴日 / 夜墨金笺主题 |

### 3.2 存档对象字段、成长与防刷边界

| 字段 | 类型 | 默认值与约束 |
| :--- | :--- | :--- |
| `inkJade`, `pendingSettlementJade` | `number` | 初始 `80` / `0`；每日俸禄 `50` |
| `lastDailyStipendDate` | `string` | `"YYYY-MM-DD"`，每日一次 |
| `activeDays` | `string[]` | 最多近 30 天；视频倍率 `min(3.0, 1.5+(days-1)*0.25)` |
| `playedMatches` | `number` | Web 内置（Cocos 独立键）；`>=3` 局正式战后开濒死强弹窗 |
| `discoveredWords` | `string[]` | 初始 `["炎","林"]`；每过 3 关按 `synthesized` 序自动解锁 1 帖 |
| `claimedRubbingRewards` | `string[]` | 已领初次拓印奖（`35` 墨玉/字）ID 集 |
| `wordLevels` | `Record<string, number>` | `0..10` 级；每级 `+8%`，升阶耗 `35*tier + lv*30` |
| `savedDefenseUnits` | `ArenaDefenseUnit[]` | 默认 `林(1,3.35)`、`土(0,3.35)`、`口(2,4.15)` |

- **结算防刷**：`TUTORIAL`/`ARENA_SELF_TEST` 零墨玉、不计正式局、不涨关；`ARENA_CHALLENGE` 胜 `75`（30+45）、败 `12` 墨玉，不推主线关；仅 `CAMPAIGN` 胜（+30，败 +10）且 `playedStage >= curStage` 时推关。
- **单侧养成**：`buildUpgradedWordsDatabase()` 仅注入玩家 `side0Db`；仅 `SCALABLE_FLAT_SKILL_KEYS`(14) 的 `value` 与 `SCALABLE_FLAT_EXTRA_KEYS`(5) 的 `extraParam` 放大，百分比/控制时长恒定。

### 3.3 【设擂斗字】快照（`ArenaFormationPayload`）与安全校验

采用单字母短键紧凑 JSON（典型 90–180 B），经 `encodeURIComponent` 拼入 Web `?arena=` 或小游戏 `wx/tt.getLaunchOptionsSync().query.arena`：

```json
{ "v": 1, "n": "墨客擂主", "s": 9, "u": [{ "w": "森", "c": 1, "y": 3.35 }, { "w": "晶", "c": 0, "y": 4.15 }] }
```

| 校验项 | 硬性边界（`parseAndValidateArenaQuery` / `detectIncomingFriendArenaQuery`） | 违规处理 |
| :--- | :--- | :--- |
| 体积与版本 | UTF-8 `<= 500 B`（`computeUtf8ByteLength`）；`v === 1` | 返 `null` |
| 数量与合法性 | `1 <= u.length <= 5`；`w` 在 `roots ∪ synthesized` 且 `spawnCount > 0`（禁法术） | 整包拒收 |
| 墨力预算 | 1 阶=3、2 阶=6、3 阶=10 墨；总墨力 `<= 30` | 超费拒收 |
| 坐标与字段 | `c`∈`0..2`；`y`∈`[3.2,4.3]`（防偷家）；Web 按 `${c}:${y>=3.8?0:1}` 去重；`n`≤8 字；`s`∈`1..999`（Cocos `>=1`） | 钳制/去重/截断 |

---

## 4. 资产质检报告与验收画廊

真源报告：[asset_qa_report.json](../../raw_assets/asset_qa_report.json)；离线画廊：[asset_gallery.html](../../asset_gallery.html)。

### 4.1 `asset_qa_report.json` 结构

顶层 8 键：`bg`(3)、`marketing`(3)、`ui`(14)、`vfx`(8)、`voices`(14)、`totals`、`qa_passed`(`true`)、`errors`(`[]`)。
- `bg/marketing/ui` 含 `name, raw_rel, prod_rel, raw_dim, prod_dim, raw_bytes, prod_bytes`（`ui` 必含 `channels: "srgba"`）；
- `vfx` 含 `name, bundle, sheet_dim, frame_spec, raw_sheet_bytes, prod_sheet_bytes, preview_webp_bytes, preview_gif_bytes, preview_frames, prod_sheet_rel, prod_json_rel, preview_webp_rel, preview_gif_rel`；
- `voices` 含 `file, wordId, text, prod_rel, codec, sample_rate, channels, duration_sec, bytes, mean_db, max_db`。

### 4.2 WebP / MP3 压缩规格与体积预算

| 分包与类别 | 数量 | 生产规格 | 实测体积（`totals`） | 预算 / 质量红线 |
| :--- | :--- | :--- | :--- | :--- |
| `main_bundle` 背景 | 3 | WebP：`512×512`、`720×1280`×2 | 151.9 KB | 首包视觉合计 **824.1 KB** |
| `main_bundle` UI | 14 | `srgba` WebP：`256×256`–`720×180` | 223.0 KB | 预估首包 ≈ 2.8 MB / 4.0 MB |
| `main_bundle` 核心 VFX | 4 | WebP：`640×480`×3、`640×720`×1 | 449.2 KB | 4×3=12 帧，15–18 fps |
| `remote_bundle` 高阶 VFX | 4 | WebP：`640×480`×3、`640×720`×1 | 510.1 KB | 后台预载，12–16 fps |
| `remote_bundle` 配音 | 14 | MP3 Mono 24kHz 48kbps | 131.3 KB | `-16 LUFS`（`-18.1~-15.8 dB`，峰 `<= -1.6 dB`） |
| `remote_bundle` 包装 | 3 | WebP×2 + PNG×1（`512×512`） | 855.5 KB | `game_icon_512.png` 无损 PNG（494.7 KB） |

### 4.3 `asset_gallery.html` 用途

零后端单文件验收画廊（内嵌 `asset_qa_report.json` 与 8 份 VFX 元数据，当前 `HOST QA PASS · 67/67 文件零错误`），支持宣纸 2×2 无缝平铺、UI 三底色（棋盘格/宣纸/深墨）查白边与叠字预览、VFX WebP 逐帧步进与 Animated WebP/GIF 对比、14 句配音单条/连播试听。

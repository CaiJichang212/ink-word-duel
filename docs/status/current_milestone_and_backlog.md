---
id: status-current_milestone_and_backlog
title: 当前版本基线（v1.2 已发版）与已知待办清单
category: status
status: active
baseline_tag: v1.2
last_verified: 2027-01-01
when_to_read:
  - 启动新开发会话前需要了解当前代码、资产、平衡仿真、测试基线与已闭环缺陷时
  - 规划 Gate 1 盲测、Gate 2 双端提审、Gate 3 埋点或下一迭代任务优先级时
keywords: [status, v1.2, v1.1, v1.0, baseline, backlog, Gate0, Gate1, Gate2, Gate3, milestone, 版本基线, 待办清单, 里程碑]
ssot_for: 当前代码/资产/测试/平衡仿真与文档治理实测基线（对齐 Git Tag v1.2）、已闭环缺陷汇总与 Gate 2/3 待办清单
---

# 当前版本基线（v1.2 已发版）与已知待办清单

> **当前基线 Tag**：`v1.2`（`package.json` `0.2.0`，最后核验 `2027-01-01`）。Gate 0 平衡与浏览器六维实玩评测均已修复复验 **PASS**（估算 `89/100 A+`），文档治理体系与自动化门禁已完成重构上线并纳入 Git；当前主要瓶颈转向 **Gate 1 真人盲测** 与 **Gate 2 Cocos 场景/字体/平台 SDK 装配**。

## 1. 当前工程实测基线（2027-01-01 磁盘实测）

| 维度 | 当前实测基线 | 验证入口 / 备注 |
| :--- | :--- | :--- |
| **代码规模与核心** | `BattleSim.ts`（2,373 行，零引擎耦合）+ 7 个 Cocos 视图脚本 + `web/src/`（6 文件）+ `tools/`（3 脚本） | `npm run typecheck`（`tsc --noEmit`）`0 Error` |
| **字库与配方真源** | `words.json` `v1.1.0`：10 母字根 + 30 合成字（二阶 19 / 三阶 11）+ 30 配方 | `困`/`沼` 已正式合入主库，`optionalExpansion` 为空槽 |
| **自动化单元测试** | Vitest **4 个测试文件 / 26 项用例全部通过**（`battle_sim` 17、`synthesis_and_config` 5、`web_profile_security` 3、`monte_carlo_regression` 1） | `npm test` 耗时约 `5.2s` |
| **蒙特卡洛平衡仿真** | `sim:10k`（`n=10,000, seed=2027`）≈`5.7s`：先手胜率 `49.0%`、局均 `4.65` 波 / `83.3s`；`sim:gate0` ≈`13s`，**0 告警 PASS** | 详参 [../workflows/simulation_and_tooling.md](../workflows/simulation_and_tooling.md) |
| **生产资产与首包实况** | `main_bundle` 视觉 `824.1 KB`（目录总计 `~908 KB`）；`remote_bundle` `~1.5 MB`（含 14 条 MP3 配音）；`dist-web/` `~1.9 MB` | `raw_assets/asset_qa_report.json`：**67/67 文件 HOST QA PASS** |
| **字体子集工具链** | `tools/subset_font.py` 实测提取默认 `262` 字 / `--include-names` `334` 字（默认告警线 `160 KB`，Gate 2 准出 `--budget-kb 150`） | 商用 `.ttf` 源字体与裁剪产物 `subset_calligraphy.ttf` **尚未入库** |
| **文档治理与门禁** | L0 `AGENTS.md` + L1 `docs/INDEX.md` + 19 篇 L2 活文档（全篇 `<=15 KB`）+ `tools/qa_docs_hygiene.py` | `npm run qa:docs` 六类静态检查（体量/元数据/索引/卫生/链接/Tag） |

## 2. 已闭环里程碑与核心缺陷汇总（`v1.0`–`v1.2`）

### 1. 版本演进

- **`v1.0`（`ae81145`）**：完成工程初始化、`BattleSim.ts` + `words.json`、7 个 Cocos 视图与程序化音效脚本、67 项生产级 WebP/VFX/MP3 资产、Vite Web 垂直切片、蒙特卡洛仿真器与初始 Vitest 套件。
- **`v1.1`（`e873f2c`）**：合入加时突然死亡（`Overtime`）、`★` 万能墨滴分支预览、法术安全校验、双端对局模式/配音冷却对齐、Web 首页大营/《千字兵谱》图鉴/【设擂斗字】编辑器与 `WebProfileService` 本地存档安全校验，完成 Gate 0/1 与浏览器六维实玩修复复验。
- **`v1.2`（2027-01-01）**：完成文档治理工程重构并将 `AGENTS.md` 与 `docs/` 全面纳入 Git，将旧 `01`–`09` 散落文档与 `origin/` 对话升级为 L0–L4 分层架构、补全 [../architecture/web_vertical_slice.md](../architecture/web_vertical_slice.md)、[../architecture/data_schemas.md](../architecture/data_schemas.md)、[../decisions/0001_core_architecture_decisions.md](../decisions/0001_core_architecture_decisions.md)（ADR-01~06）与 [../workflows/troubleshooting_matrix.md](../workflows/troubleshooting_matrix.md)，落地 `npm run qa:docs`（`tools/qa_docs_hygiene.py`）。

### 2. Gate 0 / Gate 1 / 实玩已闭环指标与缺陷

原始评测证据归档于 [../plans/completed/m0_gate_evaluations/README.md](../plans/completed/m0_gate_evaluations/README.md)（AI 日常禁读），永久结论如下：

| 评测阶段 | 修复前状态 | 修复后复验结论 | 关键修复手段 |
| :--- | :--- | :--- | :--- |
| **Gate 0 进阶平衡** | `13/20` 有条件不通过（2 P0 + 3 P1，18 项风险） | **PASS**（0 告警，仅 1 项轻微观察） | 敌我字库隔离（`side0Db`/`side1Db`）；补全 `囚`/`困`/`淡` 级缩放；设擂改 2 波集结 + 静/动差异化主场增益；Q3 陷阱字调优 |
| **Gate 0 核心指标** | 先手 `48.7%`；首关 `88.4%`；兵/诡差 `16.0pp`；`HEURISTIC/RANDOM` `59.1%`；守擂破阵 `0.8–5.3%`；升阶告警 `3/5` | 先手 `49.0%`；首关 `92.6%`；兵/诡差 `11.2pp`（`困` `54.7%`/`沐` `46.1%`）；`HEURISTIC/RANDOM` `81.3%`、`COUNTER/RANDOM` `83.5%`；守擂破阵 `33–81%`；升阶告警 `0/0` | 同上；同时修正 `enableRescue` 改为 `playedCount>=3`、默认守擂阵去非法法术字 `炎`、设擂面板取消 `slice(0,14)` 截断 |
| **Gate 1 Web 走查** | 核心交互 PASS，6 项 P2 移动端 UI/UX 问题 | **ALL PASS**（Console/Page Error `0`，50 请求 `0` 失败） | 修复镇纸飘字 `z-index`、7 格砚台 `.expanded-7` ≥44px 触控、顶栏对比度、静音/调试按钮 `aria-pressed`、引导条移出棋盘与暗色滚动条 |
| **浏览器六维实玩** | `73/100`（B）：字块叠压 `5.5`、落点 `6.8`、配音 `7.2` | 估算 **`89/100`（A+）**（4 项 P1 + 4 项 P2 全清） | 同列 Z-Sort + `±14px` 排斥；手拖列精准命中 + 全屏法术高亮；满 7 格镇纸临时扩至 8 格；敌方 `SPELL_CAST` 加 `side===0` 配音守卫；教学【焚】延迟 `~1.15s` 弹结算；900ms 普通配音保护 |

## 3. 当前已知待办与下一阶段前置（按优先级排序）

### 1. Gate 2 提审阻塞项（P0 / 工程缺口）

1. **商用书法字体子集入库**：选定 SIL OFL 1.1 授权书法源字体，运行 `python3 tools/subset_font.py --font <ttf> --budget-kb 150` 产出 `assets/main_bundle/fonts/subset_calligraphy.ttf`，复核总主包仍 `<=3.5 MB`。
2. **Cocos Creator 3.8 场景与预制体装配**：仓库目前尚无 `.scene` / `.prefab` 资产；需按 [../architecture/cocos_scene_setup.md](../architecture/cocos_scene_setup.md) 装配 `Home.scene` 与 `Battle.scene`，并补齐结算弹窗「返回首页」按钮、Overtime 专属 HUD 预告条以及 `★` 万能墨滴多分支预览。
3. **平台 SDK 与商业化接口实装**：`platform/AdService.ts`、`ArenaCloud.ts`、`ENABLE_VIDEO_STAGE_LOADER` 短视频录制宏与 Gate 3 漏斗埋点目前仅有注释/回调钩子，需对接微信/抖音小游戏 SDK（规范见 [../workflows/platform_compliance_and_telemetry.md](../workflows/platform_compliance_and_telemetry.md)）。

### 2. Gate 1 → Gate 2 验收与测试缺口（P1）

1. **真人盲测与 miniPXI**：基于 `npm run dev` 招募 5–8 名盲测玩家完成 GAP 15 秒首局冷启动录屏与 miniPXI 量化评分。
2. **Web 外围循环专项评测**：提交 `40dd205` 新增的 Web 首页大营、《千字兵谱》图鉴、墨玉升阶与【设擂斗字】编辑器尚未纳入独立实玩走查报告。
3. **iOS 真机音频自愈压测**：激励视频看完返回、来电/切后台后验证 `AudioContext.resume()` 与音效恢复，并排查 Web 首次手势创建 `AudioContext` 可能丢第一声的问题。

### 3. 数值观察与双端细节对齐（P2）

1. **Gate 0 轻微观察项与未复验指标**：`COUNTER vs HEURISTIC` 实测 `55.5%`（距 `>=56%` 门槛差 `0.5pp`）；另外早期 P1-2 目标（T3 自然出场率 `4–8%`、5 波内击破主帅 `>=75%`、第 3 关近失率 `>=15%`）需在下次调参时补全专项断言。
2. **Cocos 与 Web 防漂移小修**：
   - Cocos `HomeSceneController.ts` 的 `detectIncomingFriendArenaQuery` 补齐同格去重与 `s<=999` 钳制（对齐 Web `profile.ts`），并清理注释中残留的「28 合成字」字样。
   - Cocos 视图层接入 `SoundJuiceService` 的 `toggleMute`、`unlockAudioContext`、`preloadVoices` 调用方；Web 端评估静音状态持久化与 14 句配音预加载。
3. **战斗视觉体验微调（实玩报告留存建议）**：`晶` 穿透激光动态落点（当前固定偏移 `strikeDir * 82`）、九宫格法术（`焚`/`困`/`沼`/`昭`）3×3 范围圈可视化、墨战中抽字墨池可点击的轻量提示。

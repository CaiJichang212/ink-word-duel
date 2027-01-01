---
id: docs-index
title: 《一字千军》文档总索引与 LLM 按需路由表
category: index
status: active
last_verified: 2027-01-01
when_to_read:
  - 不确定该读哪篇文档时作为唯一入口快速检索
  - 新增、重命名或归档任意活文档时同步核对索引覆盖
keywords: [index, router, map, SSOT, docs, 文档总索引, 路由表, 架构决策, 数据契约, 验收门禁]
ssot_for: docs/ 目录全图、按任务意图路由、全仓 19 篇活文档唯一登记索引与归档区边界说明
---

# 《一字千军》文档总索引（LLM 按需路由表）

> **最高高频宪章**：[../AGENTS.md](../AGENTS.md)（每次会话常驻；当前基线 `v1.2`）。本索引登记 `docs/` 下全部 **19 篇 L2 活文档**，每篇保持**单主题 `<=15 KB`** 与顶部 8 字段 Frontmatter。**按任务意图精准只读 1–2 篇，切勿通读全目录；`plans/completed/` 与 `archive/` 日常禁读。**

## 1. 按任务意图精准路由（推荐优先使用）

| 当前任务 / 问题 | 只读文档（精确相对路径） | 核心内容 |
| :--- | :--- | :--- |
| **开新会话了解当前基线 `v1.2`、已闭环缺陷与剩余待办** | [status/current_milestone_and_backlog.md](./status/current_milestone_and_backlog.md) | 代码/资产/测试实测基线、Gate 0/1/实玩闭环结论、Gate 2/3 前置清单 |
| **查核心玩法规则、30 合成字定位、AI 导演与救赎机制** | [design/game_design_gdd.md](./design/game_design_gdd.md) | 3×5 棋盘、5 波循环、墨力经济、10 字根+30 合成字速查、近失与镇纸护印 |
| **查首页双入口、设擂规则、IAA 广告点位与墨玉成长** | [design/monetization_and_growth_plan.md](./design/monetization_and_growth_plan.md) | 设擂斗字约束、4 激励点位与前 3 局保护、墨玉升阶、抖音残局获客与首周体检 |
| **查 2022–2026 IAA 爆款规律与 2027 立项论证** | [design/market_research_2022_2026.md](./design/market_research_2022_2026.md) · [design/iaa_2027_launch_plan.md](./design/iaa_2027_launch_plan.md) | 微信/抖音爆款演进、2027 互动新政、三原型对比选型、6 周排期与生死线 |
| **改 `BattleSim` 核心契约、分层边界或首包渲染方案** | [architecture/engineering_spec_and_contracts.md](./architecture/engineering_spec_and_contracts.md) | `core/view/web/platform` 分层、核心不变量、阶段机与首包预算 |
| **改战斗核逻辑、打击感组件、VFX/配音或性能约束** | [architecture/battle_core_and_view_components.md](./architecture/battle_core_and_view_components.md) | 100ms Tick/零 GC/Overtime/Omni-ink/法术校验与 5 大视图组件契约 |
| **在 Cocos Creator 3.8 装配场景、绑 Inspector 或联调** | [architecture/cocos_scene_setup.md](./architecture/cocos_scene_setup.md) | `Battle.scene`/`Home.scene` 720×1280 节点树、跨场景衔接与字体同步 |
| **开发/排查 `web/` 浏览器垂直切片、本地存档或 `?arena=`** | [architecture/web_vertical_slice.md](./architecture/web_vertical_slice.md) | 无框架 Vite+TS 架构、4 种对局映射、`WebProfileService` 安全校验与主题/静音 |
| **查 `words.json`、VFX/语音清单、`localStorage` 或质检 Schema** | [architecture/data_schemas.md](./architecture/data_schemas.md) | 40 字/30 配方 Schema、双分包清单、9 个存档键、`?arena=` 与 `asset_qa_report` |
| **调 WebAudio 程序化音效参数、五声音阶或排查无声** | [design/procedural_audio_design.md](./design/procedural_audio_design.md) | 七大声学配方、连合升调、并发限流、14 句配音通道与 Cocos/Web 差异 |
| **改动底层架构/玩法红线/首包方案前核查已拍板决策** | [decisions/adr_index.md](./decisions/adr_index.md) · [decisions/0001_core_architecture_decisions.md](./decisions/0001_core_architecture_decisions.md) | MADR 模板与 `v1.0–v1.1` 六项核心不可逆架构决策（ADR-01~06） |
| **改数值后跑蒙特卡洛平衡仿真、调参或裁剪书法字体** | [workflows/simulation_and_tooling.md](./workflows/simulation_and_tooling.md) | `monte_carlo_sim.ts` 全 CLI/阈值、`--advanced` 四项评测与 `subset_font.py` 手册 |
| **做版本准出验收（Gate 0/1）、盲测或查评分卡** | [workflows/qa_acceptance_framework.md](./workflows/qa_acceptance_framework.md) | 四阶段 Stage-Gate、30 字技能验收矩阵、GDC 四象限、GAP/PLAY/PXI 与 100 分评分卡 |
| **准备微信/抖音双端提审、压测、合规核验或设计埋点** | [workflows/platform_compliance_and_telemetry.md](./workflows/platform_compliance_and_telemetry.md) | 双端包体/首帧/内存/崩溃红线、广告异常压测、埋点字典与首周止损线 |
| **遇到仿真告警、Web 交互/音频异常、字体或门禁报错** | [workflows/troubleshooting_matrix.md](./workflows/troubleshooting_matrix.md) | 战斗仿真、Web 交互、字体裁剪、文档门禁四大域 24 项故障速查表 |
| **新增/改/删文档或开启多 Agent 并行开发与 Git 提交** | [workflows/documentation_governance.md](./workflows/documentation_governance.md) · [workflows/ai_collaboration_and_git.md](./workflows/ai_collaboration_and_git.md) | 分层红线、8 字段模板、Single-Writer、`qa_docs_hygiene.py` 与多智能体交接协议 |

## 2. `docs/` 目录结构全图

```text
docs/
├── INDEX.md                                        # L1 总索引与 LLM 路由表（本文件）
├── design/                                         # 游戏设计、市场立项与程序化音频（What，5 篇）
│   ├── game_design_gdd.md                          # 核心玩法、30 合成字定位、AI 导演与救赎机制
│   ├── monetization_and_growth_plan.md             # 设擂斗字、IAA 变现、墨玉养成与抖音获客
│   ├── market_research_2022_2026.md                # 2022–2026 国内 IAA 小游戏爆款演进与方法论
│   ├── iaa_2027_launch_plan.md                     # 2027 平台新政、三原型选型、排期与商业生死线
│   └── procedural_audio_design.md                  # WebAudio 程序化水墨声学配方、配音与双端接线
├── architecture/                                   # 引擎核心、双端视图与数据 Schema（How，5 篇）
│   ├── engineering_spec_and_contracts.md           # 分层架构、核心契约不变量、阶段机与首包预算
│   ├── battle_core_and_view_components.md          # BattleSim 确定性核与 5 大视图组件职责契约
│   ├── cocos_scene_setup.md                        # Battle/Home 场景节点树、Inspector 绑定与联调
│   ├── web_vertical_slice.md                       # Vite+TS 浏览器可玩切片、存档安全与构建命令
│   └── data_schemas.md                             # words.json、VFX/语音清单、存档与质检 Schema
├── decisions/                                      # 已拍板架构决策记录（ADR，2 篇）
│   ├── adr_index.md                                # ADR 总索引、准入规则与 MADR 模板
│   └── 0001_core_architecture_decisions.md         # v1.0–v1.1 六项核心不可逆决策（ADR-01~06）
├── workflows/                                      # 治理、协作、工具、验收与排障流程（6 篇）
│   ├── documentation_governance.md                 # 文档分层、SSOT、归档 TTL 与门禁规范
│   ├── ai_collaboration_and_git.md                 # 多 Agent 交接、Git 提交规范与 npm 脚本速查
│   ├── simulation_and_tooling.md                   # 蒙特卡洛仿真调参与书法字体子集裁剪手册
│   ├── qa_acceptance_framework.md                  # Stage-Gate、Gate 0/1 验收矩阵与综合评分卡
│   ├── platform_compliance_and_telemetry.md        # Gate 2 双端性能合规与 Gate 3 埋点/首周体检
│   └── troubleshooting_matrix.md                   # 仿真、Web、字体与门禁 24 项高频故障速查
├── status/                                         # 当前版本实测基线与待办清单（1 篇）
│   └── current_milestone_and_backlog.md            # 基线 v1.2 实测盘点、已闭环缺陷与 Gate 2/3 待办
├── plans/                                          # 过程隔离区（在研与已收口专项方案/报告）
│   ├── active/                                     # 在研专项方案（当前为空）
│   └── completed/                                  # 已收口历史评测报告与 TTL 台账（AI 禁读）
└── archive/                                        # L4 历史归档（原始对话归档与 TTL 台账，AI 禁读）
```

## 3. 过程隔离区与历史归档入口（AI 日常禁读）

仅在人工复盘或追溯原始评测/立项对话证据时查阅，日常开发请改读上方对应 L2 活文档：

- **已收口评测报告台账**：[plans/completed/README.md](./plans/completed/README.md) · [plans/completed/m0_gate_evaluations/README.md](./plans/completed/m0_gate_evaluations/README.md)（收纳 Gate 0 平衡、Gate 1 走查与浏览器六维实玩评测原始报告，TTL `v1.3`）
- **历史原始归档台账**：[archive/README.md](./archive/README.md)（收纳初始 7 份原始策划与源码拆解对话存档 `origin_conversations/1.md`～`7.md`，TTL `v1.3`）

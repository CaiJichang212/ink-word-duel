---
id: workflows-documentation_governance
title: 《一字千军》文档编写、更新、归档与删除治理规范
category: workflows
status: active
last_verified: 2027-01-01
when_to_read:
  - 新增、重写、拆分、归档或删除 docs/ 下任意文档时
  - 版本里程碑收口、清理 plans/ 过程文档，或 npm run qa:docs 门禁失败需要排查时
keywords: [documentation, governance, SSOT, frontmatter, archive, delete, plans, snake_case, qa_docs_hygiene, INDEX, Single-Writer, TTL, 文档治理, 体量红线, 归档]
ssot_for: docs/ 目录层级与落位铁律、活文档 8 字段模板与体量红线、Single-Writer 协议、scratch 与 plans/active 准入、内容更新映射、归档/TTL/删除规范与 qa_docs_hygiene.py 门禁清单
---

# 《一字千军》文档编写、更新、归档与删除治理规范

> **核心铁律**：`docs/` 执行「单一真源（SSOT）+ 严格分层 + 过程隔离 + 自动化门禁」。活文档**单主题 ≤15 KB**、**8 字段 Frontmatter**、**纯相对路径**、**`snake_case` 命名**；代码与配置是数值/实现的唯一真源，文档只写「设计意图 + 契约 + 源码链接」；过程计划只入 `docs/plans/{active,completed}/`；废弃文档默认直接删除（前提：已提交或已备份，见 §4）。任何文档变更后必须 `npm run qa:docs` 通过。

## 1. 目录层级与落位铁律

| 层级 | 路径 | 职责与体量 | AI 读取策略 |
| :--- | :--- | :--- | :--- |
| **L0 宪章** | [../../AGENTS.md](../../AGENTS.md)、[../../README.md](../../README.md) | 高频红线、命令速查与路由入口；AGENTS 保持精简（≤100 行） | 每次会话常驻 |
| **L1 总索引** | [../INDEX.md](../INDEX.md) | 全部活文档唯一索引 + 按任务意图路由表 | 不确定读哪篇时首查 |
| **L2 活文档** | `docs/{design,architecture,decisions,workflows,status}/` | 单主题永久规范；推荐 ≤15 KB，硬上限 20 KB | 按路由只读 1–2 篇 |
| **过程隔离区** | `docs/plans/{active,completed}/` | `active/` 在研方案与验收报告；`completed/` 已收口（含 TTL 台账 `README.md`） | `active/` 按需；`completed/` 勿读 |
| **L4 历史归档** | `docs/archive/` | 过时快照与历史评测（含 TTL 台账 `README.md`） | **日常开发禁读** |

各层职责：

| 目录 | 回答的问题 | 内容 |
| :--- | :--- | :--- |
| `design/` | What | 玩法、市场、音频设计 |
| `architecture/` | How | 引擎、客户端、数据契约 |
| `decisions/` | Why | `adr_index.md`（ADR 决策台账） |
| `workflows/` | 怎么做 | 工程、QA、治理、发版流程 |
| `status/` | 现在在哪 | `current_milestone_and_backlog.md`（基线与待办） |

### 命名与洁净红线

1. **根目录洁净**：`docs/` 根仅允许 `INDEX.md` 与上表标准子目录；**严禁在根目录平铺散落 `.md`**（旧的 `0X-*.md`、`README.md`、`origin/` 已清理，不得复活）。
2. **`snake_case`**：目录与文件名一律小写英文 + 下划线；**禁中文名、空格、大写**（`INDEX.md`、`README.md`、`AGENTS.md` 除外）。
3. **零垃圾文件**：`docs/` 内禁止 `.DS_Store`、`*.log`、临时备份（`*.bak`、`*_v2.md`、`*_old.md`）。
4. **图片预算**：文档配图仅限压缩后的 WebP/JPG（≤1280px）；过程截图、调试废片留在会话暂存目录（`scratch` 目录），不入库。

## 2. 活文档编写标准

### 8 字段 Frontmatter 模板

`design/architecture/decisions/workflows/status` 下每篇 `.md` 首行必须是 `---`：

```yaml
---
id: <category>-<short-slug>        # 全局唯一，如 design-game_design_gdd
title: <中文标题>
category: design | architecture | decisions | workflows | status   # 必须与所在目录一致
status: active                      # active | deprecated（deprecated 必补 superseded_by）
last_verified: YYYY-MM-DD
when_to_read:
  - <明确触发场景>
keywords: [english, 中文]
ssot_for: <本篇唯一权威覆盖的主题范围>
---
```

### 体量、结构与链接

| 项 | 规则 |
| :--- | :--- |
| 体量 | 单篇推荐 ≤15360 B，硬上限 20480 B；超限按主题拆篇（每篇单主题）。`wc -c` 自检 |
| 结论置顶 | H1 后紧跟一段 `>` 引用块写核心结论 |
| 标题层级 | 全文仅 1 个 H1；`H1 → H2 → H3` 不跳级；**禁止 H4+** |
| 代码块 | 必须标注语言（`text` / `ts` / `bash` / `json` / `mermaid` / `yaml`） |
| 链接 | 仅相对路径且目标真实存在；**严禁**本机绝对路径、本地 `file` 协议链接、会话脑区或 `scratch` 目录路径；避免跨文件 `#anchor` |
| 去重 | 不把大段源码贴进文档；数值表指向 `assets/main_bundle/configs/words.json` 等真源，文档只留意图与关键数值摘要 |
| 冲突裁决 | 文档与代码冲突时**以代码为准**，就地更正，不留「旧版/新版」流水账 |

## 3. Single-Writer 协议与内容更新映射

### 多 Agent 写所有权

并行多子智能体/`/swarm` 作业中，以下高竞争共享文件**只有协调者（或指定唯一集成者）可写**，其他 Worker 严禁直接修改，只在交接报告中提供建议条目：

- [../../AGENTS.md](../../AGENTS.md)
- [../../README.md](../../README.md)
- [../INDEX.md](../INDEX.md)
- [../status/current_milestone_and_backlog.md](../status/current_milestone_and_backlog.md)

Worker 只可创建/修改被分配的文件；交接协议见 [./ai_collaboration_and_git.md](./ai_collaboration_and_git.md)。

### scratch 与 plans/active 准入

| 落位 | 适用对象 | 生命周期 |
| :--- | :--- | :--- |
| 会话暂存目录（`scratch` 目录） | 中间分析、Worker 交接报告、临时截图、日志切片、一次性脚本 | **永不入 Git**，随会话留档 |
| `docs/plans/active/<slug>/` | 跨会话协作、需持久评审的里程碑方案与实机验收报告 | 里程碑收口后先提炼结论回写 L2，再迁 `completed/` |

### 内容更新映射（就地覆写）

> 变更发生时**直接覆写唯一目标文档的旧条款并刷新 `last_verified`**；严禁文末堆流水账或另起 `*_v2.md`。

| 触发事件 / 变更类型 | 唯一目标文档 |
| :--- | :--- |
| 玩法规则、偏旁合成、卡牌/数值意图、模式与经济 | [../design/game_design_gdd.md](../design/game_design_gdd.md)（数值真源仍是 `assets/main_bundle/configs/words.json`） |
| IAA 市场调研、2027 发行定位与商业化增长 | [../design/market_research_2022_2026.md](../design/market_research_2022_2026.md)、[../design/iaa_2027_launch_plan.md](../design/iaa_2027_launch_plan.md)、[../design/monetization_and_growth_plan.md](../design/monetization_and_growth_plan.md) |
| 程序化音频与语音设计 | [../design/procedural_audio_design.md](../design/procedural_audio_design.md) |
| `BattleSim` 引擎、Cocos 场景控制器、Web 客户端、数据契约 | [../architecture/battle_core_and_view_components.md](../architecture/battle_core_and_view_components.md)、[../architecture/cocos_scene_setup.md](../architecture/cocos_scene_setup.md)、[../architecture/web_vertical_slice.md](../architecture/web_vertical_slice.md)、[../architecture/engineering_spec_and_contracts.md](../architecture/engineering_spec_and_contracts.md)、[../architecture/data_schemas.md](../architecture/data_schemas.md) |
| 蒙特卡洛仿真工具、平衡门禁阈值与字体裁剪 | [./simulation_and_tooling.md](./simulation_and_tooling.md) |
| 重大架构/技术选型拍板或变更 | [../decisions/adr_index.md](../decisions/adr_index.md)、[../decisions/0001_core_architecture_decisions.md](../decisions/0001_core_architecture_decisions.md)（新增或修订 ADR 状态） |
| QA 验收、Gate 评测流程、平台合规与埋点 | [./qa_acceptance_framework.md](./qa_acceptance_framework.md)、[./platform_compliance_and_telemetry.md](./platform_compliance_and_telemetry.md) |
| 高频故障定位与修复锚点 | [./troubleshooting_matrix.md](./troubleshooting_matrix.md) |
| AI 协同、Git 规范、npm 脚本 | [./ai_collaboration_and_git.md](./ai_collaboration_and_git.md) |
| 文档规则本身 | 本篇 |
| 版本基线、Tag、待办与风险 | [../status/current_milestone_and_backlog.md](../status/current_milestone_and_backlog.md)（协调者独写） |
| 新增、重命名或删除任意活文档 | 同步 [../INDEX.md](../INDEX.md)、[../../AGENTS.md](../../AGENTS.md) 与 [../../README.md](../../README.md)（协调者独写） |

## 4. 归档、TTL 与删除规范

```mermaid
flowchart TD
    A["文档变更或任务收口"] --> B{"仍为现行活文档?"}
    B -- "是" --> C["就地覆写 + 刷新 last_verified"]
    B -- "否" --> D{"被脚本/代码/其他文档强引用?"}
    D -- "是" --> E["过渡: status=deprecated + superseded_by, 清引用后再删"]
    D -- "否" --> F{"需留存复盘的完工计划/历史快照?"}
    F -- "否" --> G{"已 git commit 或已备份?"}
    G -- "是" --> H["直接删除 (默认首选)"]
    G -- "否" --> I["先提交或备份, 再删除"]
    F -- "是" --> J["先提炼永久结论回写 L2 活文档"]
    J --> K{"类型判定"}
    K -- "专项计划/报告" --> L["迁入 plans/completed/ 并登记 README.md TTL"]
    K -- "历史评测/旧快照" --> M["迁入 archive/ 并登记 README.md TTL, AI 禁读"]
```

- **本项目特例**：`docs/` 曾长期**未纳入 Git 追踪**，删除或覆写后无法靠 Git 历史找回。因此**删除/迁移前必须确认该文件已 `git commit`，或已另行备份**（如复制到会话暂存目录下的备份文件夹）；未确认前一律不删。
- **TTL 台账**：`plans/completed/README.md` 与 `archive/README.md` 各自登记来源 Tag、保留理由与预计淘汰窗口；超过 **2 个大版本**且无现行引用价值的子目录直接删除。历史快照内部的旧路径与旧链接**不重写**。
- **删除前必检三步**：
  1. `rg -n "<target_name>" AGENTS.md README.md docs/ tools/ web/ tests/` 清零残余引用；
  2. 同步更新 `docs/INDEX.md`（及必要时 `AGENTS.md`/`README.md`）；
  3. 运行 `npm run qa:docs`。

## 5. 自动化门禁：`tools/qa_docs_hygiene.py`

```bash
npm run qa:docs                                      # 等价 python3 tools/qa_docs_hygiene.py
python3 tools/qa_docs_hygiene.py --root <dir>        # 指定待检根目录（默认脚本所在仓库）
python3 tools/qa_docs_hygiene.py --expected-tag v1.2 # 精确校验基线 Tag 对齐
python3 tools/qa_docs_hygiene.py --allow-next-release # 允许 baseline_tag 高于最新 Tag（仅 Warning）
python3 tools/qa_docs_hygiene.py --strict            # 将 Warning 也视为失败（退出码 1）
```

> 另支持隐藏参数 `--today YYYY-MM-DD`，仅用于单元测试复现 `last_verified` 过期判定。

脚本见 [../../tools/qa_docs_hygiene.py](../../tools/qa_docs_hygiene.py)。存在 Error 退出码 `1`，仅 Warning 退出码 `0`（加 `--strict` 则 Warning 也返回 `1`）；**提交文档变更前必须零 Error**。

| 检查项 | 判定标准 |
| :--- | :--- |
| **1. 体量分级** | 活文档 >15360 B Warning、>20480 B Error；`AGENTS.md` >7200 B Warning、>8192 B 或 >100 行 Error |
| **2. Frontmatter 与结构** | 合法 8 必填字段；`category` 匹配目录；`id` 全局唯一；`status` 仅 `active`/`deprecated`（`deprecated` 必含 `superseded_by`）；`last_verified` 合法 `YYYY-MM-DD`（距今 >90 天或晚于今天 Warning）；单 H1、首标题 H1、`H1→H2→H3` 不跳级、无 `H4+`；无语言标注的代码块 Warning |
| **3. INDEX 覆盖** | 五类目录下全部 `active` 活文档必被 `docs/INDEX.md` 链接 |
| **4. 卫生与命名** | `docs/` 根目录仅允许 `INDEX.md` 与 7 个标准子目录；全小写 `snake_case`（`INDEX.md`/`README.md`/`AGENTS.md` 例外）；零 `.DS_Store`；`plans/active/` 单张 PNG >1.5 MiB 或目录图片合计 >12 MiB Warning；`archive/` 与 `plans/completed/` 存在时必含 `README.md` |
| **5. 链接与防泄密** | 相对链接（含图片与锚点）目标存在且不越界（`archive/` 与 `plans/completed/` 断链降级 Warning）；活文档与 `plans/active/`（含围栏内）零禁用字样（本机用户目录前缀、本地 `file` 协议、脑区目录与 `scratch` 目录路径） |
| **6. 基线 Tag 对齐** | `status` 文档 `baseline_tag`（`vX.Y` 格式）与最新 Git `v*` Tag（或 `--expected-tag`）对齐（`--allow-next-release` 时更高版本仅 Warning），且与 `AGENTS.md`/`docs/INDEX.md` 围栏外「基线 vX.Y」声明一致；无 `.git` 或无 `v*` Tag 时输出 `[INFO]` 跳过比对 |

> [!NOTE]
> 本节描述的是门禁的设计意图；具体阈值与实现以脚本源码为准，二者冲突时以脚本为准并回写本篇。

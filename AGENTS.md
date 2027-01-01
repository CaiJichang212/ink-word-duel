# 《一字千军》（ink-word-duel）开发与协作宪章

> **当前基线**：`v1.2`（`package.json` `0.2.0`，最后核验 `2027-01-01`）。全仓文档总索引见 [docs/INDEX.md](docs/INDEX.md)；状态与待办见 [docs/status/current_milestone_and_backlog.md](docs/status/current_milestone_and_backlog.md)。

## 1. 核心架构红线

- **战斗核零耦合**：[assets/scripts/core/BattleSim.ts](assets/scripts/core/BattleSim.ts) 严禁引入 `cc`、DOM 或浏览器全局对象；100ms 固定帧率、确定性种子、热路径零临时数组分配，同源驱动 Cocos 视图、Web 垂直切片与万局仿真（见 [ADR-01](docs/decisions/0001_core_architecture_decisions.md)）。
- **配置与字库 SSOT**：[assets/main_bundle/configs/words.json](assets/main_bundle/configs/words.json)（v1.1.0，10 母字根 + 30 合成字 + 30 配方）为唯一数值真源；改动 `words.json` 或 `BattleSim.ts` 后**必跑** `npm run typecheck && npm test && npm run sim:10k`，数值大调必跑 `npm run sim:gate0`。
- **双端边界与防漂移**：Cocos（`assets/scripts/view/*`）与 Web（`web/src/*`）共享 `BattleSim.ts` 与 `words.json`，表现层/存档/音效独立实现；战斗规则下沉 `BattleSim`，改局外经济、图鉴、设擂（`?arena=`）或配音规则须同步评估两端。
- **关键玩法与商业化不变量**：`★` 万能墨滴仅匹配 1 阶母字根配方且单局 ≤2 枚；【镇纸护印】每局 1 次且前 3 局（`playedCount < 3`）禁弹窗；【设擂斗字】快照 UTF-8 ≤500 B、≤5 驻场字（`spawnCount > 0`）、≤30 墨，玩家强化字库 `side0Db` 禁污染敌方 `side1Db`。
- **首包与字体红线**：小游戏首包硬线 `<4 MB`（目标 `<=3.5 MB`），核心音效走 WebAudio 程序化合成；新增 UI 书法字须同步 [tools/subset_font.py](tools/subset_font.py) 的 `CORE_UI_TEXT`（Gate 2 准出 `--budget-kb 150`）。

## 2. QA 门禁与 Git 纪律（仓库根目录执行）

```bash
npm run typecheck && npm test && npm run sim:10k  # 代码/配置提交标准门禁（26 项 Vitest + 万局回归）
npm run sim:gate0                                 # Gate 0 进阶平衡评测（四象限/Bot梯度/升阶/设擂）
npm run qa:docs                                   # 文档卫生门禁（增/改/删 docs/ 后必跑）
npm run dev                                       # 启动 Web 垂直切片（http://localhost:5173）
npm run build:web                                 # 构建 Web 生产产物至 dist-web/
```

- **Git 卫生**：在 `ink-word-duel/` 独立仓根目录操作；单行小写 `<type>(<scope>): <english summary>` 原子提交；**禁提交** `node_modules/`、`dist-web/`、`raw_assets/*`（`asset_qa_report.json` 例外）、日志、`.env*`、`.DS_Store`；禁擅自 `git push` 或改已发 Tag。
- **文档治理与 Single-Writer**：活文档遵循单主题 `<=15 KB`、8 字段 Frontmatter、纯相对路径与 `snake_case`；并行多代理中 `AGENTS.md`、`README.md`、`docs/INDEX.md`、`docs/status/current_milestone_and_backlog.md` 实行 Single-Writer；**`docs/plans/completed/` 与 `docs/archive/` 为 AI 日常禁读区**。

## 3. 按需精准路由表（遇事单读 1–2 篇）

| 任务场景 | 必读文档 |
| :--- | :--- |
| 当前基线 `v1.2`、已闭环缺陷与 Gate 2/3 待办 | [docs/status/current_milestone_and_backlog.md](docs/status/current_milestone_and_backlog.md) |
| 玩法规则、30 字库定位、商业化与留存设计 | [docs/design/game_design_gdd.md](docs/design/game_design_gdd.md) · [docs/design/monetization_and_growth_plan.md](docs/design/monetization_and_growth_plan.md) |
| 2022–2026 市场调研与 2027 IAA 立项论证 | [docs/design/market_research_2022_2026.md](docs/design/market_research_2022_2026.md) · [docs/design/iaa_2027_launch_plan.md](docs/design/iaa_2027_launch_plan.md) |
| 战斗核与视图组件 / 工程契约 / 数据 Schema | [docs/architecture/battle_core_and_view_components.md](docs/architecture/battle_core_and_view_components.md) · [docs/architecture/engineering_spec_and_contracts.md](docs/architecture/engineering_spec_and_contracts.md) · [docs/architecture/data_schemas.md](docs/architecture/data_schemas.md) |
| Cocos 场景装配 / Web 垂直切片 / 程序化音频 | [docs/architecture/cocos_scene_setup.md](docs/architecture/cocos_scene_setup.md) · [docs/architecture/web_vertical_slice.md](docs/architecture/web_vertical_slice.md) · [docs/design/procedural_audio_design.md](docs/design/procedural_audio_design.md) |
| 已拍板不可逆架构决策（ADR-01~06） | [docs/decisions/adr_index.md](docs/decisions/adr_index.md) · [docs/decisions/0001_core_architecture_decisions.md](docs/decisions/0001_core_architecture_decisions.md) |
| Stage-Gate 验收、双端合规与埋点、仿真调参 | [docs/workflows/qa_acceptance_framework.md](docs/workflows/qa_acceptance_framework.md) · [docs/workflows/platform_compliance_and_telemetry.md](docs/workflows/platform_compliance_and_telemetry.md) · [docs/workflows/simulation_and_tooling.md](docs/workflows/simulation_and_tooling.md) |
| 文档治理门禁 / 多 Agent 协作 / 高频故障秒查 | [docs/workflows/documentation_governance.md](docs/workflows/documentation_governance.md) · [docs/workflows/ai_collaboration_and_git.md](docs/workflows/ai_collaboration_and_git.md) · [docs/workflows/troubleshooting_matrix.md](docs/workflows/troubleshooting_matrix.md) |

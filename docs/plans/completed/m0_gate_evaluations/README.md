# M0 Gate 评测报告归档台账（TTL）

> 本目录收纳 2026-12-30 完成的三份一次性评测报告（Gate 0 平衡、Gate 1 Web 走查、浏览器实玩六维）。三者均已收口：所列缺陷全部修复并复验通过，永久结论已回写 L2 活文档，本目录仅作追溯证据，**AI 日常禁读**，预计 v1.3 前评估删除。

## 一、 TTL 台账

| 文件 | 来源里程碑 / Tag | 保留理由 | 永久结论已回写到 | 预计淘汰窗口 |
| --- | --- | --- | --- | --- |
| [gate0_balance_evaluation_report.md](gate0_balance_evaluation_report.md) | 基线评测对象为 v1.0（`ae81145`）之后的 v1.1.0 词库；修复并入 v1.1（`194ee19` 核心调优、`00e38cc` 视图对齐，Tag `v1.1`=`e873f2c`） | 保留修复前后平衡指标（策略梯度、四象限、Lv.5/10 养成、6 套守擂阵）作为数值回归参照 | `docs/workflows/qa_acceptance_framework.md`（Gate 0 门槛与评测方法）、`docs/status/current_milestone_and_backlog.md`（基线指标与遗留观察项） | v1.3 前评估删除 |
| [gate1_web_walkthrough_report.md](gate1_web_walkthrough_report.md) | v1.1（Web 垂直切片 `fa3d2bd` 起，UX 修复并入 `40dd205`） | 保留 6 项 P2 UI/UX 缺陷及复验证据；Gate 1 → Gate 2 范围缺口清单的出处 | `docs/workflows/qa_acceptance_framework.md`（Gate 1 走查清单）、`docs/status/current_milestone_and_backlog.md`（Gate 2 前缺口） | v1.3 前评估删除 |
| [browser_playtest_evaluation_report.md](browser_playtest_evaluation_report.md) | v1.1（Tag `v1.1`=`e873f2c`，回归测试与安全测试同批提交） | 保留六维实玩评分与 4 项 P1 + 4 项 P2 根因定位、复验证据 | `docs/workflows/qa_acceptance_framework.md`（六维实玩评测维度）、`docs/status/current_milestone_and_backlog.md`（评分与已关闭缺陷） | v1.3 前评估删除 |

## 二、 维护规则

- 报告正文是评测当时的快照：测试数（18→20→21）、行号、文件位置以现行代码与 `docs/status/` 为准。
- 淘汰前需确认 L2 文档已完整承接结论，删除后不留重复副本（Git 历史即可追溯）。
- 如需复跑：`npm run sim:gate0`（`--advanced --games=10000 --seed=2027`），结果应与台账中的「修复后」指标对照。

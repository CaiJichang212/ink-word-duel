---
id: workflows-ai_collaboration_and_git
title: AI 协同分工、交接协议与 Git 规范
category: workflows
status: active
last_verified: 2027-01-01
when_to_read:
  - 启动多智能体/子智能体并行任务、划分写所有权或跨阶段交接时
  - 准备 git commit、检查 .gitignore 追踪边界，或查询 npm 脚本用法时
keywords: [AI collaboration, subagent, swarm, handover, context explosion, git, commit, gitignore, npm scripts, vitest, vite, 协同, 交接, 提交规范, 脚本速查]
ssot_for: 多 Agent 分工与交接协议、防上下文爆炸纪律、Git 提交与忽略规范、npm 脚本速查、子项目工作目录隔离
---

# AI 协同分工、交接协议与 Git 规范

> **结论**：多 Agent 协作遵循「**按文件切分写所有权 + 阶段产物落 Markdown + 跨阶段只传摘要与路径**」；共享文件 Single-Writer；Git 提交为单行小写 `type(scope): summary`，**不提交** `node_modules/`、`dist-web/`、`raw_assets/` 大文件、日志与 `.DS_Store`，**未经用户明确要求不得 `git push`**。所有命令在 `ink-word-duel/` 子项目根目录执行。

## 1. 多 Agent 分工与交接协议

### 分工原则

| 角色 | 职责 | 写权限 |
| :--- | :--- | :--- |
| 协调者（Coordinator） | 拆任务、写简报、集成与最终校验、独写高竞争文件 | `AGENTS.md`、`README.md`、`docs/INDEX.md`、`docs/status/current_milestone_and_backlog.md` |
| Worker / 子智能体 | 只完成被分配的文件或模块，写交接报告 | 仅被分配的文件，**互不重叠** |
| 只读调研 / 验证者 | 大范围读码、核对事实、复核产物 | 无（只回摘要） |

- **按文件切分**：任务按文件/目录划分写所有权，避免并发改同一文件；Single-Writer 细则见 [./documentation_governance.md](./documentation_governance.md)。
- **共享简报**：协调者把规则、目标结构、事实基线写成一份简报，Worker 先读简报再动手；简报内的「已核实事实」可直接引用，无需重复验证。
- **代码为准**：文档与源码（`assets/`、`web/`、`tools/`、`tests/`、`package.json`）冲突时以代码为准并就地更正，差异记入交接报告。

### 交接协议（防上下文爆炸）

1. **阶段产物落 Markdown**：每阶段的完整成果写入约定的文件（仓内 `docs/` 或会话暂存目录（`scratch` 目录）），**不靠对话传递正文**。
2. **跨阶段仅传「摘要 + 路径」**：交接报告 ≤50 行，含文件清单（路径 + 字节数 + `id`）、一句话摘要、关键结论（≤10 条）、差异清单、遗留问题与对 Single-Writer 文件的建议条目。
3. **收尾返回一行**：`<报告路径> | 文件数 | 一句话结论`，不回传正文。
4. **主会话节流**：需通读大量文件或大量图片时下放给子智能体，主会话只接收结构化摘要；Shell 输出先用 `head`/`wc`/过滤再回传，不倾倒万字原文；会话逼近上下文上限前主动落盘交接并切新会话。
5. **自检清单**：`wc -c` 体量；grep 检索本机绝对路径前缀为空；标题层级；代码块语言；链接目标存在；再跑 `npm run qa:docs`。
6. **续接不重做**：接手中断任务时，先盘点「前序摘要 + 磁盘实际产物 + `git diff --stat`」，只补最小差量。
7. **用户止损指令优先**：用户要求停止或收尾时，立即终止在跑子智能体、不再派生新一轮，诚实汇报已验与未验边界。

### 产物落位

| 产物 | 位置 | 入 Git |
| :--- | :--- | :--- |
| 中间分析、交接报告、备份、临时截图、日志 | 会话暂存目录（`scratch` 目录） | 否 |
| 跨会话评审的里程碑方案与验收报告 | `docs/plans/active/<slug>/` | 是 |
| 永久规范与决策 | `docs/{design,architecture,decisions,workflows,status}/` | 是 |

## 2. Git 规范

### 提交格式

```text
<type>(<scope>): <english summary>
```

- **单行、小写、祈使句、句末无句号**；type 取 `feat | fix | refactor | test | docs | chore | perf`。
- 现有历史采用的 scope：`core`（`assets/scripts/core`）、`view`（`assets/scripts/view`）、`web`、`tools`、`assets`；文档用 `docs`，测试用 `test`。
- 按依赖自底向上做**分层原子提交**（`chore → docs → tools → core → view → web → assets`），一次提交只做一件事。

```text
feat(core): add overtime sudden-death and omni-ink branching
fix(web): guard profile import against malformed payload
docs(governance): rebuild docs into layered living documents
```

### 追踪与忽略边界

权威规则见 [../../.gitignore](../../.gitignore)。

| 类别 | 规则 |
| :--- | :--- |
| **严禁提交** | `node_modules/`、`dist/`、`dist-web/`、`*.tsbuildinfo`、`coverage/`、`.vitest/`、Cocos 生成目录（`library/ local/ temp/ profiles/ build/`）、`raw_assets/*` 大文件（仅 `raw_assets/asset_qa_report.json` 例外）、`.env` 与 `.env.*`（`.env.example` 例外）、`*.log`/`logs/`、`__pycache__/`、`.venv/`、`.DS_Store`、编辑器目录（`.vscode/ .idea/`） |
| **必须追踪** | 源码（`assets/scripts`、`web/src`、`tools`、`tests`）、`assets/` 下生产版 WebP/MP3/配置、`package.json` 与 `package-lock.json`、`docs/`（重构后须纳入版本管理） |
| **体量** | 不提交未压缩源图与大二进制；生产资源走 `assets/`，原始素材留 `raw_assets/` 本地 |

### 红线

- **禁擅自 `git push`**：推送、打 Tag 须用户明确要求；已推送的 Tag 视为不可变。
- **禁擅自回滚**：不对未提交改动执行 `git reset --hard`/`checkout -- .`/`clean -fd`；Worker 在并行任务中**不做** `commit/push/checkout/reset`，由协调者统一提交。
- **提交前自检**：`npm run typecheck && npm test`（改动 `docs/` 时加 `npm run qa:docs`）；`git status --short` 确认无 `dist-web/`、日志、`.DS_Store` 混入；检查无密钥（`sk-`、`ghp_`、`AIza`、`PRIVATE KEY` 零命中）。
- **docs 删除前**：`docs/` 曾长期未被 Git 追踪，删除前须确认已提交或已备份（见 [./documentation_governance.md](./documentation_governance.md)）。
- **基线 Tag**：当前最新 Tag 为 `v1.2`，`package.json` 版本 `0.2.0`；基线对齐由 `npm run qa:docs` 校验。

## 3. npm 脚本速查

脚本真源：[../../package.json](../../package.json)。

| 命令 | 作用 |
| :--- | :--- |
| `npm run dev` | Vite 开发服务器，端口 5173 |
| `npm run build:web` | 构建浏览器版到 `dist-web/`（不入库） |
| `npm run preview:web` | 预览构建产物，端口 4173 |
| `npm run typecheck` | `tsc --noEmit` 类型检查 |
| `npm test` | Vitest 全量用例（`tests/*.test.ts`） |
| `npm run sim` | 蒙特卡洛仿真（默认参数）`tools/monte_carlo_sim.ts` |
| `npm run sim:10k` | 1 万局、`--seed=2027` 基线仿真 |
| `npm run sim:gate0` | `--advanced` 1 万局、`--seed=2027`，Gate 0 平衡门禁 |
| `npm run qa:docs` | 文档卫生门禁 `python3 tools/qa_docs_hygiene.py` |

> 字体子集化工具为 Python 脚本，直接运行 `python3 tools/subset_font.py`（依赖 `pip install fonttools`），未封装为 npm 脚本。

## 4. 子项目工作目录隔离

`ProjectGame/` 是多个独立游戏项目的父工作区，各子项目拥有独立 `.git`、依赖与门禁：

- **所有** Git、npm、测试、仿真与 QA 命令必须先 `cd` 到 `ink-word-duel/` 再执行，**不要在父目录运行**；不要跨子项目修改文件或引用其路径。
- 动手前先读本项目 [../../AGENTS.md](../../AGENTS.md) 与 [../INDEX.md](../INDEX.md)；临时大文件与未审校产物放会话暂存目录（`scratch` 目录）或 `.gemini-task/` 沙盒，**不要堆入 `assets/` 或 `docs/`**。
- 本项目与 `escape-nanjing/`（Godot）互不共享门禁脚本；其治理文档仅作风格参考，规则不得照搬。

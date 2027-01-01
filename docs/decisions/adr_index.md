---
id: decisions-adr_index
title: 架构决策记录（ADR）索引与治理规程
category: decisions
status: active
last_verified: 2027-01-01
when_to_read:
  - 准备修改战斗核心架构、双端共享边界、万能墨滴与镇纸护印规则、设擂分波守擂机制、音频/字体首包方案或文档治理红线前，先核查既有已拍板决策
  - 新增高返工成本的不可逆技术或玩法治理决策，需要沉淀为编号 ADR 时
keywords: [ADR, architecture decisions, MADR, 架构决策, 决策记录, 选型理由, 不可逆决策, 治理]
ssot_for: 全仓 ADR 目录索引、新增准入规则、不可篡改原则与 MADR 编写模板
---

# 架构决策记录（ADR）索引与治理规程

> 本目录沉淀《一字千军》（`ink-word-duel`）已拍板的核心技术、玩法边界与工程治理决策，防止跨会话重复推翻已验证方案。日常实现契约与细节见 [../architecture/engineering_spec_and_contracts.md](../architecture/engineering_spec_and_contracts.md)、[../architecture/battle_core_and_view_components.md](../architecture/battle_core_and_view_components.md) 与 [../design/game_design_gdd.md](../design/game_design_gdd.md)。

---

## 1. 已拍板 ADR 索引

| 编号 | 决策主题 | 状态 | 生效基线 | 所在文档 |
| :--- | :--- | :---: | :---: | :--- |
| ADR-01 | 零引擎耦合的确定性单文件战斗核（`BattleSim.ts`） | `Accepted` | `v1.0–v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |
| ADR-02 | 双端表现层独立实现 + 共享 `BattleSim.ts` 与 `words.json` | `Accepted` | `v1.0–v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |
| ADR-03 | ★万能墨滴限定一阶配方与前 3 局镇纸护印保护 | `Accepted` | `v1.0–v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |
| ADR-04 | 【设擂斗字】异步快照、2 波分波守擂与敌我字库隔离 | `Accepted` | `v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |
| ADR-05 | 程序化 WebAudio 合成音效 + 按需裁剪书法字体子集 | `Accepted` | `v1.0–v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |
| ADR-06 | L0–L4 文档分层、Single-Writer 协议与 `qa_docs_hygiene.py` 门禁 | `Accepted` | `v1.1` | [0001_core_architecture_decisions.md](./0001_core_architecture_decisions.md) |

---

## 2. 新增 ADR 准入与生命周期规则

- **何时必须新增 ADR**：仅当决策具备高返工成本或跨模块不可逆约束时新建 `NNNN_<snake_case>.md`，包括但不限于：改动核心仿真架构与双端共享边界、修改首包体积或商业化红线机制、调整异步 PVP/数据契约，或变更文档/测试门禁治理体系。局部 UI 样式调整或单字数值微调无需单列 ADR。
- **不可篡改原则**：已进入 `Accepted` 状态的 ADR 严禁直接改写或删除历史结论；若未来因业务或技术演进需要推翻旧方案，必须新建后续编号 ADR 说明新决策，并在旧条目状态栏标注 `Superseded by ADR-XX`。
- **单篇体量与门禁校验**：每篇 ADR 须包含标准 8 字段 YAML Frontmatter（`category: decisions`），采用 MADR 三段式（Context → Decision → Consequences），单篇体量严格控制在 `<= 15 KB`（推荐 `<= 14.5 KB`），提交前必须通过 [../workflows/documentation_governance.md](../workflows/documentation_governance.md) 规定的 `npm run qa:docs`（`python3 tools/qa_docs_hygiene.py`）校验。

---

## 3. MADR 编写模板

```markdown
## N. ADR-XX：<简短决策标题>

- **Status**: `Accepted` | `Superseded by ADR-YY`

### Context
触发该决策的玩法痛点、平台限制、性能/首包约束或仿真评测证据。

### Decision
最终拍板的方案、核心不变量/阈值参数，以及明确拒绝的替代方案。

### Consequences
- **正向**：带来的架构、体验、数值或协作收益。
- **代价**：引入的维护成本、约束边界与必须遵守的防回退红线。
```

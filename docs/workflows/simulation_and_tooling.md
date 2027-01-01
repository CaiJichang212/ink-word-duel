---
id: workflows-simulation_and_tooling
title: 数据表、蒙特卡洛仿真与字体子集化工具手册
category: workflows
status: active
last_verified: 2027-01-01
when_to_read:
  - 修改 words.json（汉字属性/配方）后需要跑平衡仿真、读懂告警并调参
  - 需要运行或扩展 tools/monte_carlo_sim.ts（含 --advanced 的 Gate 0 进阶评测、--strict/--json 做门禁）
  - 需要裁剪书法字体（tools/subset_font.py）、核对首包字体字符集与体积预算
keywords: [monte carlo, simulation, balance, words.json, gate0, subset font, fonttools, tsx, 蒙特卡洛, 字体子集化]
ssot_for: words.json 数据表结构说明、monte_carlo_sim.ts 的运行方式/CLI 参数/告警阈值/调参流程、subset_font.py 的参数与字符集构成
---

# 数据表、蒙特卡洛仿真与字体子集化工具手册

> **结论**：数值真源是 [words.json](../../assets/main_bundle/configs/words.json)（10 母字根 + 30 合成字 + 30 条配方，`optionalExpansion` 现为空槽）；`tools/monte_carlo_sim.ts` 零引擎依赖、直接驱动正式 `BattleSim.ts`，用 `npm run sim:10k`（约 6 秒）做日常回归、`npm run sim:gate0`（约 13 秒）做 Gate 0 进阶评测；调参只看「非镜像胜率」，二阶 >62% / 三阶 >68% 即超模；字体用 `tools/subset_font.py` 按 words.json 自动收字，首包字体预算默认 160 KB。

## 1. 数据表：`words.json`

| 字段 | 内容（当前 `version` 1.1.0） |
| --- | --- |
| `boardSpec` | 3 列 × 5 行、`tickMs` 100、`maxWaves` 5、备战 10 s、每波 12 s、主帅 1500 HP、墨砚 5 格、初始墨 6、每波回墨 5 |
| `roots` | 10 个母字根：人、木、火、水、土、刀、口、日、月、王 |
| `synthesized` | 30 个合成字（二阶/三阶）：从 众 坐 林 森 圭 垚 全 炎 焱 焚 淡 吕 品 昌 晶 吐 灶 枉 朋 沓 旺 明 休 沐 囚 召 昭 困 沼 |
| `recipes` | 30 条配方（`partA` + `partB` → `resultId`），与 `synthesized` 一一对应 |
| `optionalExpansion` | 扩展槽；`困`、`沼` 已于 v1.1.0 正式并入主字库，当前 `words`/`recipes` 均为空数组 |

- 各汉字的 `hp`、`atk`、`skill.{effectKey,value,extraParam,durationMs}`、`tier`、`archetype`、`tagLabel`、`decomposeInto` 等以该 JSON 为准，**文档不重复抄录**；仿真结果表中的各项阈值是固定步长（Fixed-Tick）模型下的灰盒基准，接入真实客户端拖拽耗时后仍可能需要微调。
- 加载路径优先级：显式路径 → `<cwd>/assets/main_bundle/configs/words.json` → 相对脚本的 `../assets/main_bundle/configs/words.json` → `<cwd>/words.json`（见 `loadWordsDatabase`）。`subset_font.py` 另含 `assets/main_bundle/words.json` 候选。

## 2. 蒙特卡洛仿真器 `tools/monte_carlo_sim.ts`

源码：[monte_carlo_sim.ts](../../tools/monte_carlo_sim.ts)。仅依赖 Node 内置模块（`node:fs`/`node:path`/`node:perf_hooks`）与仓库内的 `BattleSim.ts`，因此仿真即真实战斗规则，修改 `BattleSim.ts` 或 words.json 后须重跑。

### 2.1 运行方式与 CLI 参数

```bash
# package.json 封装（推荐，需先 npm install）
npm run sim          # 默认 10,000 局、seed 2027
npm run sim:10k      # --games=10000 --seed=2027
npm run sim:gate0    # --advanced --games=10000 --seed=2027（Gate 0 进阶评测）

# 直接调用并自定义参数
npx tsx tools/monte_carlo_sim.ts --games=20000 --seed=42 --json=sim_report.json
npx tsx tools/monte_carlo_sim.ts --advanced --strict --games=10000 --seed=2027
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--games=N` | 10000 | 对称自博弈局数，下限钳制为 100 |
| `--seed=N` | 2027 | 随机种子（`0` 或非数字回落为 2027）；对比调参前后差值必须固定同一 seed |
| `--advanced` | 关 | 切换为 Gate 0 进阶评测套件（见 2.3）；该模式下 `--include-expansion` 不生效 |
| `--include-expansion` | 关 | 基础模式下把 `optionalExpansion.words` 纳入卡池；当前扩展槽为空，实际无效果 |
| `--strict` | 关 | 存在告警时设置 `process.exitCode = 1`（基础模式看 `alarms`，进阶模式看 `gate0Warnings`），用于门禁 |
| `--json=PATH` | 无 | 把完整报告对象以 JSON 写入 `PATH` |

> [!NOTE]
> 旧文档提到的 `node --experimental-strip-types` 直跑方式未纳入 `package.json` 脚本；统一以 `tsx`（已在 `devDependencies`）为准。仿真类型检查随 `npm run typecheck` 进行；回归用例见 `tests/monte_carlo_regression.test.ts`（`npm test`，10,000 局、seed 2027）。

### 2.2 基础模式：对称胜率、告警与 IAA 漏斗

1. **对称自博弈**：`games` 局 `NORMAL_AI` vs `NORMAL_AI`，统计每个 T2/T3 合成字的「全局胜率」与「非镜像胜率」（剔除双方同时打出同一字的局，避免镜像稀释）。
2. **告警阈值**（仅统计非镜像场次 ≥ `max(30, games × 0.4%)` 的字）：

| 阶位 | 超模（▲） | 偏弱（▼） |
| --- | --- | --- |
| 二阶 | 非镜像胜率 >62% | <38% |
| 三阶 | 非镜像胜率 >68% | <45% |

3. **IAA 动态难度漏斗**：各跑 `funnelGames = min(2000, max(200, games/5))` 局：
   - 第 1 关（`STAGE1_EASY_AI`，新手信心期）：玩家无广告胜率，建议 **>80%**；
   - 第 3 关（`STAGE3_NEAR_MISS_AI`，近失卡点期）：玩家无广告胜率、险胜/濒死红线触发率（己方主帅最低血量占比落入 (0, 20%]）、激励视频潜在转化面（败局或最低血量 ≤25%）。
4. 回归基线（`tests/monte_carlo_regression.test.ts`）：先手胜率 ∈ [45%, 55%]、第 1 关胜率 ≥80%、第 3 关激励意图率 ≥45%、零告警。

### 2.3 进阶模式 `--advanced`（Gate 0 进阶评测）

先跑一次完整基础套件（`games` 局），再依次追加：

| 阶段 | 局数（固定） | 内容 | 告警条件 |
| --- | --- | --- | --- |
| 1/4 四象限表 | 复用基础结果 | 30 合成字按「选取率（Pick Rate）× 非镜像胜率」分 Q1 核心/强卡、Q2 隐性黑马、Q3 人气陷阱、Q4 弱势冷门；T2 胜率中线 50%、T3 中线 56%，选取率以各阶中位数为界；另给出偏强/偏弱「观察」档（T2 >58%/<43%，T3 >64%/<50%） | 同 2.2 的超模/偏弱告警 |
| 2/4 三档 Bot 梯度矩阵 | 每组 1,000 局（上下半场换边去先手偏差） | `HEURISTIC_BOT` vs `RANDOM_BOT`、`COUNTER_BOT` vs `HEURISTIC_BOT`、`COUNTER_BOT` vs `RANDOM_BOT` | HEURISTIC 对 RANDOM 胜率 <72%（策略梯度偏窄）；COUNTER 对 HEURISTIC <56%（克制深度偏浅） |
| 3/4 墨玉局外升阶体检 | Lv.5 / Lv.10 各 4,000 局 | 按 `LEVEL_STAT_GROWTH = 0.08`（每级 +8% 固定值缩放 HP/ATK 及可缩放技能数值）重跑对称博弈，输出胜率漂移 Top6（pp） | 升阶后出现基础告警即记为「养成膨胀」 |
| 4/4 设擂斗字极值压测 | 6 套 28～30 墨力毒瘤阵（森晶品、森晶晶、众坐垚、森灶休昌、众众明人、品晶林口）× 每种模式 400 局 | 对比「旧版预摆 + AI 增援」与「现网两波集结守擂 + 主场增益」对常规（HEURISTIC）与克制（COUNTER）玩家的破阵率 | 分波守擂下克制玩家破阵率 <25%（死阵）；常规玩家破阵率 >85%（过易） |

- 全部告警汇总进 `gate0Warnings`；无告警时输出「Gate 0 全部进阶平衡与极值压测项通过」。
- 2027-01-01 实测：`npm run sim:10k` 耗时约 5.7 s（先手胜率 49.0%，均 4.65 波、约 83.3 s/局）；`npm run sim:gate0` 约 13 s，无风险告警。

### 2.4 调参流程

1. 只盯「非镜像胜率」而非「全局胜率」：高出勤二阶过渡字（如 从、炎）常双方同出，一胜一负把全局胜率拉向 50%，非镜像胜率才暴露单卡真实强度。
2. 三阶字需三个母字根分两步合成，非镜像胜率落在 **56%～66%** 属合理正反馈；二阶字（仅需两个母字根，如 枉、全）冲到 **>62%** 时，优先下调 words.json 中其 `durationMs`（例：枉 策反 5000 → 4000），再用**相同 `--seed`** 重跑对比差值。
3. 改动后依次：`npm run sim:10k` → `npm run sim:gate0`（必要时加 `--strict`）→ `npm test`。

## 3. 书法字体子集化 `tools/subset_font.py`

源码：[subset_font.py](../../tools/subset_font.py)；依赖 `pip install fonttools`。

微信/抖音小游戏的 `wx.loadFont` / `tt.loadFont` 要求标准 `.ttf`（不支持 `.woff2`，脚本强制 `flavor=None`）。脚本自动收集战斗字、角标字、首屏 UI 字与符号，裁剪字体并剥离 `DSIG/GPOS/GSUB/kern/hdmx/VDMX/LTSH/PCLT` 等表，保留字体版权 name 记录（OFL 合规）；可将 8MB～15MB 的开源书法字体压至约 70KB～140KB（视源字体笔画复杂度）。

```bash
pip install fonttools
python3 tools/subset_font.py --font raw_assets/<你的开源商用书法字体>.ttf
python3 tools/subset_font.py --font <src.ttf> --include-names --budget-kb 200
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--font` | 必填 | 源 TTF 路径（须具备免费商用授权） |
| `--config` | 自动检索 | words.json 路径；默认依次找 `assets/main_bundle/configs/words.json`、`assets/main_bundle/words.json`、`words.json` |
| `--out` | `assets/main_bundle/fonts/subset_calligraphy.ttf` | 输出 TTF；同目录旁生成 `<out>.manifest.json`（字符构成、体积、缺字、预览字符集） |
| `--include-names` | 关 | 把图鉴全名也打入书法字体；默认图鉴说明走系统字体省空间 |
| `--budget-kb` | 160 | 首包字体体积告警线（KB），超出打印警告并建议换更精简字体或关闭 `--include-names` |

**字符集构成**（按 2027-01-01 的 words.json 实测，去重后）：

| 分组 | 来源 | 字数 |
| --- | --- | --- |
| `combat_ids` | 所有 `id`、`decomposeInto`、配方 `partA/partB/resultId` 的汉字 | 40 |
| `tag_chars` | 各字 `tagLabel` 技能角标 | 74 |
| `ui_chars` | 脚本内置 `CORE_UI_TEXT`（首页双一级入口、兵谱、设擂斗字、局内状态、结算印章等高频 UI 词） | 141 |
| `symbols` | `ASCII_AND_SYMBOLS`（数字与常用符号） | 27 |
| `name_chars` | 仅 `--include-names`：各字 `name` 图鉴全名 | 132 |
| **合计（去重）** | 默认 **262 字**；加 `--include-names` 后 **334 字** | |

- 该数字随 words.json 与 `CORE_UI_TEXT` 变化，**新增首页/结算等 UI 文案后必须同步扩充 `CORE_UI_TEXT` 并重新裁剪**，否则线上出现缺字方框；脚本会对源字体缺失的字形打印「缺失字形」警告。
- 脚本仅汇总 `roots`、`synthesized` 与 `optionalExpansion.words`；若日后新增其他数据来源需同步修改收字逻辑。
- 客户端如何加载子集字体与首页字集同步提醒，见 [cocos_scene_setup.md](../architecture/cocos_scene_setup.md)。

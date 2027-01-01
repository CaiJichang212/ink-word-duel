---
id: workflows-qa_acceptance_framework
title: QA 验收与综合评测框架（Stage-Gate · Gate 0/1 · 评分卡）
category: workflows
status: active
last_verified: 2027-01-01
when_to_read:
  - 判断版本准出标准或规划 QA 验收顺序时
  - 改动 words.json、BattleSim.ts 或控制器后确认 Gate 0 门禁与 npm 命令时
  - 调整平衡阈值、解读蒙特卡洛/四象限/Bot 梯度报告时
  - 组织新手盲测（GAP/PLAY/PXI）或填写 100 分制评分卡时
keywords: [qa, acceptance, stage-gate, gate0, gate1, monte-carlo, balance, GAP, PLAY, PXI, scorecard, 验收, 评测, 门禁]
ssot_for: Stage-Gate 总览、Gate 0 功能验收、平衡阈值与四象限诊断、Gate 1 体验评测、评分卡与 5 步落地顺序、工程基线与 npm 命令
---

# QA 验收与综合评测框架

> **核心结论**：质量分**验收**（Pass/Fail，P0 一票否决）与**评测**（量化打分），按 Gate 0→1→2→3 串联：逻辑/数值 → 切片体验 → 双端真机合规 → 冷启动商业化（后二者见 [platform_compliance_and_telemetry.md](./platform_compliance_and_telemetry.md)）。Gate 0 已基本自动化闭环（`typecheck` 通过、Vitest 4 文件 26 项全绿、万局仿真与四象限/三档 Bot 已落地）；缺口在场景装配、平台 SDK、字体实产与真机验收。任一 P0 不过，**禁入下一阶段或提审**。

## 一、方案总览

```mermaid
flowchart LR
    G0["Gate 0 逻辑与数值"] --> G1["Gate 1 切片体验"] --> G2["Gate 2 真机与合规"] --> G3["Gate 3 冷启动商业化"]
    G3 -->|"达标"| Scale["放大与扩充"]
    G3 -->|"D1<18% 或 IPU 异常"| G0
```

### 1. 工程基线

| 类别 | 已完成（可验收） | 待补齐（Gate 2 前） |
| --- | --- | --- |
| **核心与单测** | `typecheck` 过；Vitest **4 文件 26 项**：`battle_sim` 17、`synthesis_and_config` 5、`web_profile_security` 3、`monte_carlo_regression` 1 | 墨玉升阶 Lv.1–10 集成测；设擂 30 墨极值单测 |
| **数值仿真** | `sim:10k` 万局 0 告警；`sim:gate0`（三档 Bot、四象限、Lv 膨胀、毒瘤阵）已在 `monte_carlo_sim.ts` 实现 | 进阶评测未作 CI 硬门禁（需 `--strict`）；线上数据回灌 |
| **客户端与切片** | `web/`（`dist-web` ≈1.9MB）；Cocos `assets/scripts/view/*`；`main_bundle` ≈908KB、`remote_bundle` ≈1.5MB | `Home.scene`/`Battle.scene` 装配与真机构建；`subset_calligraphy.ttf` 实产与授权核验 |
| **平台 SDK** | 仅钩子：`adProvider`（0.35s 模拟）、`arenaShareProvider`；`onShow` 音频自愈 | 实装 `AdService.ts`、`ArenaCloud.ts`、埋点、防沉迷、`ENABLE_VIDEO_STAGE_LOADER` |

### 2. npm 命令速查

| 命令 | 作用 |
| --- | --- |
| `npm test` | `vitest run`（4 文件 26 项，含 10k 回归） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run sim` / `sim:10k` | `monte_carlo_sim.ts`（`--games= --seed= --include-expansion --strict --json=`）/ 固定 10k 局 seed 2027 |
| `npm run sim:gate0` | `--advanced` 进阶评测；加 `-- --strict` 有告警返回 1 |
| `npm run dev` / `build:web` / `preview:web` | Vite 开发（5173）/ 构建 `dist-web` / 预览（4173） |

提交门禁：`npm run typecheck && npm test && npm run sim:10k`。

## 二、方法论基准

阈值依据：PLAY/GAP 启发式、PXI/miniPXI（Vanden Abeele 等，*IJHCS* 2020）、GDC 自动对战平衡（Monte Carlo、多层 Bot、Pick-Rate vs Win-Rate、反均质化）、移动 QA（帧时间 Pacing、Crash-Free、泄漏/热节流）；平台基准见 [platform_compliance_and_telemetry.md](./platform_compliance_and_telemetry.md)。

## 三、Gate 0：核心玩法、配置与确定性验收

> 每次改动 `words.json`、`BattleSim.ts` 或核心控制器后必跑；阻断项 100% 通过。

### 1. 数据表与资源契约

- [ ] **30 字完备性**：[words.json](../../assets/main_bundle/configs/words.json) 10 字根 + 30 合成字（含 `困`/`沼`）+ 30 配方，无悬空引用，均有 `decomposeInto`（`optionalExpansion` 默认不参与）。
- [ ] **合成对称与防跳阶**：`(A,B)==(B,A)`；非法与 `★+★` 返 `null`；`★` 仅替 T1 字根，禁 `T1+★→T3`。
- [ ] **视听资产对齐**：核验 `raw_assets/asset_qa_report.json`、[InkAssetManifest.ts](../../assets/scripts/view/InkAssetManifest.ts)、[voices_manifest.json](../../assets/remote_bundle/voices/voices_manifest.json)（14 条语音），sRGBA 无白边黑边。
- [ ] **字体零缺字**：[subset_font.py](../../tools/subset_font.py) 覆盖战斗/角标/首页 UI（新增字须同步 `CORE_UI_TEXT`），**0 豆腐块**。

### 2. 确定性核与 30 字技能矩阵

命令：`npm run typecheck && npm test`（[tests/](../../tests/)、[BattleSim.ts](../../assets/scripts/core/BattleSim.ts)）。

| 子项 | 关键验证点 | 准出 |
| --- | --- | --- |
| **确定性回放** | 同 `seed` 同输入，两局胜负、将印与 `SimEvent` 序列 | 字节级一致 |
| **对象池与零 GC** | 连续生成/阵亡 >90 单位（超 `MAX_UNITS=64`）与密集事件 | 干净复用、不越界不丢事件 |
| **30 字技能** | 五派系：`众`(≥3 减伤)、`坐`(不晕霸体 `垚`)、`森`(跨列拦截+30% 反伤)、`焚`(引爆木阵 1.2x 真伤破盾)、`淡`(驱散减攻)、`晶`(穿透 1.3× 破盾)、`品`(三连切后)、`枉`(策反 5.5s)、`朋`(70% 镜像)、`沓`(双重部署)、`召`(复活)、`昭`(≤30% 穿盾斩杀)、`困`(九宫定身)、`沼`(毒+减速+空场打将印) | 30 字全断言通过 |
| **IAA 与救赎** | ① 满槽领 `★` 扩至 6 格；② 扩砚台至 7 格+2 墨；③ 首次致死锁 1 血抛 `RESCUE_PROMPT`，确认回 50%+震退眩晕 ≥2s+天降 T3；④ 二次致死直接结算，拒绝判负 | 无死锁、不可重复复活 |
| **养成与跨场景** | ① 前 3 局新手保护；② 倍率 1.5x→3.0x（+0.25/日）；③ 升阶 ≤10 级（+8%/级，百分比类不膨胀）；④ 设擂 ≤30 墨/≤5 字，JSON ≤500B | 边界与键值互通无异常 |

## 四、数值平衡与策略深度评测

命令：`npm run sim:10k` / `npm run sim:gate0`（实现见 [monte_carlo_sim.ts](../../tools/monte_carlo_sim.ts)，细节见 [simulation_and_tooling.md](./simulation_and_tooling.md)）。

### 1. 基础平衡阈值

| 指标 | 方法 | 合格区间 / 红线 | 抓手 |
| --- | --- | --- | --- |
| 阵营对称 | 10k 局同策略互搏 | **45%–55%**（理想 48–52%） | 列坐标、索敌序、同帧偏差 |
| 二阶非镜像胜率 | 剥离双边同出 | **42%–62%**（>62% 告警） | 控/策反时长或护盾 |
| 三阶非镜像胜率 | 同上 | **54%–68%**（>68% 超模） | 倍率、范围、联动 |
| 首关无广告通关 | 1k–2k 局新手模式 | **≥85%（红线 ≥80%）** | 首局正反馈锚定 |
| 第 3 关近失触发 | 主帅最低血 1%–20% 或复活意向 | **≥45%（理想 50–65%）** | DirectorAI 节奏 |
| 单局时长 | 结算波次换算 | **90–120s**（5 波内 ≥85%） | 防拖平或前 2 波秒杀 |

### 2. 进阶深度评测（GDC 四象限）

1. **三档 Bot 梯度**：`Random` < `Heuristic`（派系贪心）< `Counter`（见木合焚/人海合焱/重盾合晶）。**达标**：Counter 高于 Heuristic ≥8–15%，Heuristic 高于 Random ≥25%；代码门禁：H vs R <72% 或 C vs H <56% 告警（换边消先手偏差）。
2. **四象限诊断**（选率取同阶中位，胜率枢轴 T2=50%、T3=56%）：**Q1** 高选高胜（超模必削）；**Q3** 高选低胜（陷阱需加强）；**Q2** 低选高胜（黑马靠图鉴引导）；**Q4** 低选低胜（废卡重做）。**反均质化**：允许 `枉`/`焚`/`沓` 高方差爽感。
3. **养成与毒瘤阵体检**：Lv.0→10（每级 +8%，最高 `1.80×` / +80% 基础属性）不破核心克制；30 墨内毒瘤阵（如 `森+晶+枉`、`垚+灶+休`）须至少 2 套无养成常规阵可破。

## 五、Gate 1：可玩切片体验与 GUR 评测

> 对象：5–8 名新玩家（泛休闲 50–60% + 策略 40–50%）+ 2–3 名专家走查。

### 1. GAP 首局 15 秒冷启动（无干预出声思考 + 录屏）

| 评测项 | 观察点 | 达标 |
| --- | --- | --- |
| 0–4s 首步 | 自主完成 `火+火→炎` 并落盘 | 成功率 **≥90%**，犹豫 **≤3s** |
| 5–10s 链式 | 理解 `木+木→林→焚` 递进 | 无求助 **≥85%** |
| 拾起预览 | 金边+虚影角标不被拇指遮挡 | **0 人**被挡 |
| 容错归位 | 非法落点弹性归位+木鱼音 | 100% 流畅 |
| 情绪锚定 | 15s 大捷后主动进第 2 局 | 续玩率 **≥90%** |
| 2–3 局探索 | 10s 备战独立合出新字 | ≥2 新字者 **≥80%** |

### 2. PLAY 启发式与手感走查

| 维度 | 核查要点 | 标准 |
| --- | --- | --- |
| 清晰度 | <6.1 寸竖屏 10+ 单位阵营色、血/盾/状态 | 0 误认、笔画不糊 |
| 40ms 顿帧 | Hitstop 期间拖拽砚台 | 60FPS 不断触不漂移 |
| 震屏与残墨 | 连放 `焱`/`焚`/镇纸；残墨 ≤48 在棋子下 | 不眩晕、低噪点 |
| 声学 | 五声音阶爬升、并发限流、14 句配音同步 | 无爆音/刺耳/截断 |
| 广告自愈 | 看完 30s 视频/切后台返（`EVENT_SHOW`/`wx.onShow`） | WebAudio 100% 恢复 |

### 3. PXI / miniPXI（7 分制，试玩 3–5 局后填写）

| 层级 | 构念 | 达标 |
| --- | --- | --- |
| 功能后果 | 易用性 / 目标规则清晰度 / 进度反馈 / 视听吸引力 / 精通感 | ≥5.5 / ≥5.5 / ≥5.6 / ≥5.4 / ≥5.0 |
| 心理社会 | 胜任感 / 自主性 / 沉浸与愉悦 | ≥5.3 / ≥5.0 / ≥5.2 |

## 六、综合评分卡与 5 步落地顺序

### 1. 发布前评分卡（100 分制）

| 模块 | 权重 | 细项 | 底线 |
| --- | :---: | --- | :---: |
| A. 逻辑确定性（Gate 0） | 20 | 30 字(10)+回放/无死锁(5)+IAA/外围(5) | **≥18**（0 P0） |
| B. 数值与策略深度 | 15 | 万局 0 告警(6)+漏斗(5)+Bot 梯度(4) | **≥12** |
| C. 体验与 GUR（Gate 1） | 25 | GAP(8)+视听不断触(8)+PXI(9) | **≥20** |
| D. 性能与合规（Gate 2） | 20 | 包/帧/内存(10)+异常恢复(5)+合规(5) | **≥17**（合规满分） |
| E. 商业与传播（Gate 3） | 20 | D1/D7(8)+IPU(6)+裂变吸量(6) | **≥14** |

评级：**S(90–100)** 申激励并滚雪球投放；**A(80–89)** 微调放量；**B(70–79)** 限期修复；**C(<70) 或触红线**：止损重构。

### 2. 5 步落地顺序

1. **Gate 0 复验**：`npm run typecheck && npm test && npm run sim:10k`；数值变更跑 `sim:gate0`。
2. **Gate 1 内测**：`npm run dev` 招 5–8 名盲测，GAP 录屏+miniPXI。
3. **补工程缺口**：① 免费商用字体 `python3 tools/subset_font.py --font <ttf> --budget-kb 150`；② 装配 `Home/Battle.scene`；③ 实装 `AdService`/`ArenaCloud`/埋点。
4. **双端真机（Gate 2）**：按 [platform_compliance_and_telemetry.md](./platform_compliance_and_telemetry.md) 4 档机型验收。
5. **灰测（Gate 3）**：引入 500–1,000 自然流，按阈值止损或放大。

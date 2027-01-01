---
id: decisions-0001_core_architecture_decisions
title: ADR-0001：核心战斗架构、玩法边界、首包资源与文档治理六大既定决策
category: decisions
status: active
last_verified: 2027-01-01
when_to_read:
  - 评估是否拆分或耦合 BattleSim.ts、调整 Cocos 与 Web 双端共享边界、修改万能墨滴/镇纸护印/设擂守擂规则、替换程序化音效/字体裁剪方案，或变更文档治理门禁时
  - 新会话接手核心重构、商业化调优或平台适配前，核查已验证的不可逆决策与防回退红线
keywords: [ADR, MADR, BattleSim, Cocos, Web, 万能墨滴, 镇纸护印, 设擂斗字, WebAudio, subset_font, Single-Writer, qa_docs_hygiene, 架构决策]
ssot_for: ADR-01 至 ADR-06 六项已拍板核心架构与治理决策的 Context、Decision 与 Consequences 权威记录
---

# ADR-0001：核心战斗架构、玩法边界、首包资源与文档治理六大既定决策

> 返回索引见 [./adr_index.md](./adr_index.md)。以下 6 项决策均已在 `v1.0–v1.1` 基线经 26 项 Vitest 单测、`npm run sim:gate0` 万局蒙特卡洛回归与 Web 实玩评测闭环验证，未经新 ADR 正式替代不得回退。

---

## 1. ADR-01：零引擎耦合的确定性单文件战斗核（`BattleSim.ts`）

- **Status**: `Accepted`

### Context
《一字千军》同时需要支撑微信/抖音小游戏正式端（Cocos Creator 3.8）、浏览器快速试玩/GUR 评测端（Vite + Canvas），以及 10,000 局级蒙特卡洛数值平衡仿真（Node/TSX）。若战斗逻辑依赖 Cocos `cc` 节点生命周期或浏览器 `DOM`/`requestAnimationFrame`，不仅无法在无头环境跑出秒级万局压测，还会在不同端之间产生逻辑漂移。早期设计稿曾规划将 `WordSchema.ts`、`SynthesisMap.ts`、`DirectorAI.ts` 拆为多文件，但在高频调参与跨端引用下容易出现循环依赖与边界碎片化。

### Decision
1. 将完整战斗规则、类型契约（`WordConfig`/`SkillSpec`/`ArenaDefenseUnit`）、合成索引（`SynthesisEngine`）、导演 AI（`DirectorMode`）与战斗主循环统一内聚于单文件 [../../assets/scripts/core/BattleSim.ts](../../assets/scripts/core/BattleSim.ts)（当前 2373 行），严禁引入任何 `cc`、`window`、`document` 或平台 SDK 依赖。
2. 战斗推进锁死 **100 ms 固定时间步长**（`spec.tickMs = 100`），通过 `tickAccumulatorMs` 累积消费 `dtMs` 并配合可注入伪随机种子，保证相同输入序列在 Cocos、Web 与 CLI 仿真下输出完全确定。
3. 热路径（`stepCombatTick`、邻接预览、合成候选查询）避免无谓临时对象分配，由 `BattleSim.ts` 同源驱动 Cocos 视图、Web 垂直切片与 [../../tools/monte_carlo_sim.ts](../../tools/monte_carlo_sim.ts)（实测 `npm run sim:10k` 约 5.7 s，`npm run sim:gate0` 约 13 s）。

### Consequences
- **正向**：一份战斗核同时充当游戏运行态与平衡评测真源，消除「仿真模型与真机逻辑不一致」的根本隐患；26 项 Vitest 用例可直接无头验证全部核心规则。
- **代价**：`BattleSim.ts` 单文件体积较大，新增机制须严守内部模块分段与无副作用规范，禁止将表现层动画计时、音频播放或弹窗状态塞入核心仿真器。

---

## 2. ADR-02：双端表现层独立实现 + 共享 `BattleSim.ts` 与 `words.json`

- **Status**: `Accepted`

### Context
小游戏上线目标平台为微信/抖音（需 Cocos Creator 3.8 工程与分包体系），但 Cocos 编辑器冷启动与打包周期较长，不利于高频玩法手感迭代、自动化浏览器走查（Gate 1）与远程 GUR 实玩评测。若在双端之上强行抽象一套跨 Cocos/Canvas 的统一 UI 渲染层，会大幅增加适配复杂度并拖慢垂直切片验证。

### Decision
1. **核心与配置唯一共享**：两端共同消费 [../../assets/scripts/core/BattleSim.ts](../../assets/scripts/core/BattleSim.ts) 与 [../../assets/main_bundle/configs/words.json](../../assets/main_bundle/configs/words.json)（10 母字根 + 30 合成字 + 30 配方，详见 [../architecture/engineering_spec_and_contracts.md](../architecture/engineering_spec_and_contracts.md)）。
2. **表现层与外围服务独立实现**：Cocos 端由 `assets/scripts/view/*`（[../../assets/scripts/view/BattleSceneController.ts](../../assets/scripts/view/BattleSceneController.ts)、[../../assets/scripts/view/HomeSceneController.ts](../../assets/scripts/view/HomeSceneController.ts)、`SoundJuiceService.ts` 等）承载，使用 `sys.localStorage` 与 Cocos 音频通道；Web 垂直切片由 `web/src/*`（[../../web/src/main.ts](../../web/src/main.ts)、[../../web/src/profile.ts](../../web/src/profile.ts)、[../../web/src/sound.ts](../../web/src/sound.ts)）独立实现（详见 [../architecture/web_vertical_slice.md](../architecture/web_vertical_slice.md)），使用浏览器 `localStorage` 与 `?arena=` URL 参数降级。
3. **防漂移红线**：凡涉及规则判定、数值计算、升阶公式或守擂约束的变更，优先下沉至 `BattleSim.ts` / `words.json`；两端独立的持久化键、新手门控（如前 3 局救赎）与守擂校验逻辑修改时，必须成对同步核查。

### Consequences
- **正向**：Web 切片可秒级热更新并直接支撑自动化浏览器评测与实玩打磨（实玩评分由 73 提升至 89/100），同时不污染 Cocos 正式发包管线。
- **代价**：外围壳层（存档、音效、设擂面板、激励弹窗触发条件）存在双端并行维护成本，若只修一端极易产生口径漂移；需通过单测（含 `web_profile_security`）与清单巡检兜底。

---

## 3. ADR-03：★万能墨滴限定一阶配方与前 3 局镇纸护印保护

- **Status**: `Accepted`

### Context
IAA 轻度策略小游戏同时面临两项设计张力：一方面，若万能合成道具可无限制直合三阶终极字，会摧毁 10 母字根到二阶、三阶的构筑博弈并导致单局强度失控；另一方面，过早向新玩家弹出激励视频救赎弹窗会显著拉低前 3 局留存与口碑，违背 IAA 新手期「先爽再付费/看广告」的留存铁律（详见 [../design/game_design_gdd.md](../design/game_design_gdd.md) 与 [../design/monetization_and_growth_plan.md](../design/monetization_and_growth_plan.md)）。

### Decision
1. **★万能墨滴（`OMNI_WORD_ID = '★'`）限定一阶配方与单局上限**：在 `BattleSim.ts` 的 `SynthesisEngine` 索引中，`★` 仅匹配一阶母字根参与的配方，禁止两枚 `★` 互合，且单局使用上限锁死为 **2 枚**（`omniUsedCount` 追踪），并优先提示最佳升级目标。
2. **前 3 局镇纸护印保护**：每局仅触发 1 次濒死时停救赎（`rescueUsed`），但 Cocos 端（`BattleSceneController.ts` 读取 `playedCount >= 3`）与 Web 端（`WebProfileService.shouldEnableRescuePopup()`）统一在玩家完成 **前 3 局之前** 关闭 `enableRescueFreeze` 弹窗；教学局（`TUTORIAL`）与设擂自我验阵（`ARENA_SELF_TEST`）默认关闭，好友设擂挑战（`ARENA_CHALLENGE`）仍按 `playedCount >= 3` 开启。
3. 放弃「允许万能字直合三阶」与「第 1 局即弹救赎激励」两种激进变现方案。

### Consequences
- **正向**：既保留了 `★` 关键时刻补齐缺字根的救场爽感，又守住三阶字的构筑稀缺性；前 3 局零广告打扰配合首关无广告胜率 92.6%（Gate 0 实测）与第 3 关激励意向 57.9%，兼顾留存与后续变现转化。
- **代价**：双端均需维护局数计数与弹窗门控状态，测试救赎弹窗时必须通过专用调试入口或满足局数门槛，避免误判为功能失效。

---

## 4. ADR-04：【设擂斗字】异步快照、2 波分波守擂与敌我字库隔离

- **Status**: `Accepted`

### Context
为承接微信 2027 好友互动激励政策，首页设立【设擂斗字】异步 1v1 玩法，需要通过极简分享载荷传递守擂阵容。但在 Gate 0 进阶平衡压测（`npm run sim:gate0`，`seed=2027`）中暴露出两项阻塞性 P0 缺陷：
1. 守擂方此前叠加常规 `NORMAL_AI` 无限增援，导致 6 套 30 墨毒瘤阵破阵率骤降至 **0.8%–5.3%**，几乎无法攻破；
2. 局外墨玉升阶时，敌我双方错误共享同一份 `upgradedDb`，导致玩家升级高阶字的同时把敌方同字一并强化，产生「养成被自身抵消」的数值倒挂（Lv.5/Lv.10 分别触发 3/5 项告警）。

### Decision
1. **极简异步快照契约**：守擂阵容仅允许驻场字（`spawnCount > 0`，法术字禁入），固定 **3 列 × 2 排（6 阵位）**，约束为 **墨力上限 30、最多 5 字**；使用单字母短键 `{ w, c, y }`（`ArenaDefenseUnit`）序列化，确保分享 JSON 稳居 **≤ 500 字节**，并在 Web 端 [../../web/src/profile.ts](../../web/src/profile.ts) 执行严格白名单与预算反篡改校验。
2. **2 波分波守擂 + 动静差异化主场增益**：在 `BattleSim.ts` 中取消设擂模式下的无限 AI 增援，改为 `scheduleArenaDefenseWaves()` 将守擂阵容按 **第 1 波墨力 ≤ 20、余量编入第 2 波** 拆分为 2 波集结；驻守建筑/阵地赋予 **1.45× HP / 1.35× ATK** 主场固防增益，移动冲锋兵种限定为 **1.12× HP / 1.05× ATK** 以防冲脸死阵。
3. **敌我字库彻底隔离**：`BattleSim` 构造函数支持独立的 `side0Db` 与 `side1Db`，并通过 `sideWordMaps[0/1]` 隔离双方成长曲线，同时补全 `囚`/`困`/`淡` 的 `extraParam` 随级缩放。

### Consequences
- **正向**：Gate 0 复验全面 PASS——6 套 30 墨守擂阵破阵率回归 **33%–81%**（0 告警），墨玉 Lv.5/Lv.10 告警归零（3/5 → 0/0），且 ≤ 500 B 快照可直接走小游戏分享参数或 URL 查询串，无需重型实时对战服务器。
- **代价**：新增任何可入阵字或特殊技能参数时，必须在 `BattleSim.ts` 的升阶缩放逻辑与 `profile.ts` / `HomeSceneController.ts` 的守擂白名单同步登记；设擂默认模板不得包含法术字。

---

## 5. ADR-05：程序化 WebAudio 合成音效 + 按需裁剪书法字体子集

- **Status**: `Accepted`

### Context
微信/抖音小游戏首包体积存在 **< 4 MB** 生死线（关系首包转化率 > 60%）。若引入常规高码率背景音乐、数十条离散 `.wav`/`.mp3` 战斗音效以及完整 8–15 MB 免费商用书法中文字体，首包将瞬间爆仓。当前 `main_bundle` 实况约 0.9 MB、`remote_bundle` 约 1.5 MB，必须从底层技术路线守住体积红线。

### Decision
1. **程序化 WebAudio 合成主音效**：所有高频交互与战斗反馈（落笔、合成、受击、大招、镇纸时停等）统一采用 WebAudio 振荡器、噪声包络与滤波实时合成——Cocos 端见 [../../assets/scripts/view/SoundJuiceService.ts](../../assets/scripts/view/SoundJuiceService.ts)（兼容 `wx.createWebAudioContext` 与切后台/看完激励视频后自动唤醒），Web 端见 [../../web/src/sound.ts](../../web/src/sound.ts)（完整声学设计见 [../design/procedural_audio_design.md](../design/procedural_audio_design.md)）；仅将 14 句国风高光吟诵人声放入 `remote_bundle/voices/voice_*.mp3` 按需远程加载。
2. **按需裁剪书法字体子集**：弃用全量中文字体，使用 [../../tools/subset_font.py](../../tools/subset_font.py)（基于 `fonttools`）从 `words.json` 与核心 UI 文本动态提取必要汉字生成 `assets/main_bundle/fonts/subset_calligraphy.ttf`，默认体积告警预算锁定 **160 KB**（实测默认字符集 262 字、`--include-names` 334 字，详见 [../workflows/simulation_and_tooling.md](../workflows/simulation_and_tooling.md)）。

### Consequences
- **正向**：核心音效零音频包体占用，书法字体控制在百 KB 级，为首包留足安全余量，且程序化参数可随连击数与合成阶数动态变调增强爽感。
- **代价**：程序化音色需要精细包络调校避免尖锐失真；新增任何汉字或 UI 文案后必须重跑 `subset_font.py` 防缺字；iOS 真机激励视频返回后的 WebAudio 恢复链路须持续纳入真机回归。

---

## 6. ADR-06：L0–L4 文档分层、Single-Writer 协议与 `qa_docs_hygiene.py` 门禁

- **Status**: `Accepted`

### Context
项目在 `v1.0–v1.1` 迭代中迅速积累了 9 份编号大文档及 7 份原始对话记录，出现单篇超 24 KB、源码骨架大片粘贴导致与 `BattleSim.ts` / `words.json` 脱节、用例数与数值口径多处漂移（如旧文记 28 字/21 用例，实为 30 字/26 用例）等问题，严重增加多 Agent 与跨会话协作的上下文开销与误改风险。

### Decision
1. **确立 L0–L4 五层文档架构**：`L0`（项目根 `AGENTS.md`，`<= 100 行 / 8192 B`）→ `L1`（`docs/INDEX.md` 全局路由）→ `L2`（`docs/{design,architecture,decisions,workflows,status}/` 单主题活文档，强制 8 字段 Frontmatter，推荐 `<= 15 KB`、硬上限 `20 KB`）→ `L3`（`docs/plans/{active,completed}/` 过程与评测报告隔离区）→ `L4`（`docs/archive/` 历史归档，AI 日常禁读）。
2. **推行 Single-Writer（单写者）与代码真源原则**：每个事实域仅一份活文档拥有写所有权，协调者独占 `AGENTS.md`、`README.md`、`docs/INDEX.md` 与 `docs/status/current_milestone_and_backlog.md`；活文档严禁照搬源码大段实现，统一改写为「契约 + 不变量 + 源码相对路径链接」。
3. **落地自动化门禁**：以纯 Python3 标准库编写 [../../tools/qa_docs_hygiene.py](../../tools/qa_docs_hygiene.py)（封装为 `npm run qa:docs`），在提交前自动拦截体量超限、Frontmatter 缺失、H4+ 跳级、未标语言代码块、死链、本机绝对路径/临时区泄露以及 Git Tag 基线不一致（细则见 [../workflows/documentation_governance.md](../workflows/documentation_governance.md)）。

### Consequences
- **正向**：新会话可按 `AGENTS.md` → `INDEX.md` 低成本精准路由，彻底消除跨文档数值打架与本机路径污染，历史评测证据留在 `plans/completed/` 可追溯而不干扰日常推理。
- **代价**：每次结构性功能或配置变更须同步更新对应 SSOT 活文档并运行 `npm run qa:docs`；在文档描述禁用路径规则时须避免字面触发路径正则。

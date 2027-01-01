---
id: workflows-troubleshooting_matrix
title: 《一字千军》高频故障速查矩阵（症状 → 根因 → 修复锚点）
category: workflows
status: active
last_verified: 2027-01-01
when_to_read:
  - 遇到 BattleSim 仿真告警、配方校验失败、设擂破阵率异常或数值回归时
  - 遇到 Web 端字块重叠、特效列错位、满格吞字、配音串播、WebAudio 静音或存档被拒时
  - 遇到字体裁剪工具 subset_font.py 报错、体积超预算，或 npm run qa:docs 门禁拦截时
keywords: [troubleshooting, BattleSim, words.json, sim:gate0, sim:10k, WebAudio, iOS, localStorage, arena, subset_font, fonttools, qa_docs_hygiene, 故障排查, 报错速查]
ssot_for: 《一字千军》四大域（战斗仿真、Web 交互、字体工具链、文档门禁）高频故障「症状 → 根因 → 修复与验证命令」速查表
---

# 《一字千军》高频故障速查矩阵（症状 → 根因 → 修复锚点）

> **使用方式**：按报错症状或异常现象直查本表；需完整设计契约与实现细节时，按最右列跳转对应活文档。

## 1. 战斗核与数值仿真

| 症状 / 报错 | 一句话根因 | 立即修复 / 验证命令 | 详述文档 |
| :--- | :--- | :--- | :--- |
| 墨玉升阶 Lv.5/Lv.10 后胜率毫无变化或养成收益被完全抵消 | 敌我共用同一份 `upgradedDb`，导致敌方同步吃到玩家养成倍率 | 核查 [BattleSim.ts](../../assets/scripts/core/BattleSim.ts) 保持 `side0Db` / `side1Db` 隔离；跑 `npm run sim:gate0` 验证 Lv.5/Lv.10 告警为 `0/0` | [battle_core_and_view_components.md](../architecture/battle_core_and_view_components.md) |
| 设擂斗字 30 墨守擂阵破阵率骤降至 `0.8%–5.3%`（死阵告警） | 守擂 AI 开启了无限 `NORMAL_AI` 增援，叠满预摆阵后压死进攻方 | 守擂模式取消无限增援，保持 2 波集结 + 静/动差异化主场增益；跑 `npm run sim:gate0` 确认常规/高玩破阵率在 `25%–85%` 带内 | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| `words.json` 改动后合成失效或 `tests/synthesis_and_config.test.ts` 失败 | 配方 `partA`/`partB`/`resultId` 与 `roots`/`synthesized` 不一致，或扩展字未正确并入主字库 | 核对 [words.json](../../assets/main_bundle/configs/words.json) 30 条配方一一对应且 `id` 无拼写错误；跑 `npm test` 回归 26 项用例 | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| `npm run sim:10k` / `sim:gate0` 出现 `▲` 超模或 `▼` 偏弱告警 | 二阶字非镜像胜率 >62%/<38% 或三阶字 >68%/<45%（多见于 `durationMs` 过长） | 只盯「非镜像胜率」调 [words.json](../../assets/main_bundle/configs/words.json)；固定 `--seed=2027` 对比：`npx tsx tools/monte_carlo_sim.ts --advanced --strict --games=10000 --seed=2027` | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| `COUNTER` vs `HEURISTIC` 胜率略低于 `56%` 观察线（如 `55.5%`） | 克制策略与通用启发式在部分过渡阵上收益接近，属轻微观察项 | 先排除随机波动（换 `--seed` 对照），再评估是否微调 Q3 陷阱字或克制权重；以 `npm test` 与 `sim:gate0` 综合判定 | [qa_acceptance_framework.md](./qa_acceptance_framework.md) |
| 改完规则后两次仿真结果无法对比 | 未固定随机种子，或混用了默认 `games` 参数 | 调参前后必须使用同一 `--seed` 与 `--games`：`npm run sim:10k`（固定 `--seed=2027`），必要时加 `--json=sim_report.json` 留档对比 | [simulation_and_tooling.md](./simulation_and_tooling.md) |

## 2. Web 垂直切片与交互

| 症状 / 报错 | 一句话根因 | 立即修复 / 验证命令 | 详述文档 |
| :--- | :--- | :--- | :--- |
| 同列多名士兵字块严重叠压、前后遮挡错乱 | 缺少按纵坐标的层级排序与同列横向排斥偏移 | 检查渲染层 Z-Sort 与同列 `±14px` 排斥偏移逻辑；在 `390×844` 视口复测多兵同列推进 | [web_vertical_slice.md](../architecture/web_vertical_slice.md) |
| 手拖法术落点与实际特效触发列不一致 | 选列坐标与 VFX 目标列解耦，或未区分单列/全屏法术 | 确保单列法术（如【炎】）精准命中手拖列，全屏法术触发全盘高亮；参考 `BattleSceneController` 与 Web 端派发路径 | [web_vertical_slice.md](../architecture/web_vertical_slice.md) |
| 砚台满 7 格时触发「镇纸」导致新抽/返还字块被吞 | 槽位容量写死为 7，镇纸临时扩位缺失 | 允许镇纸态临时扩至 8 格（同时保持 `.expanded-7` 单格触控 ≥44px）；实玩验证满格镇纸不丢字 | [web_vertical_slice.md](../architecture/web_vertical_slice.md) |
| 敌方释放法术时误播我方低沉男声吟诵，或两句配音刚念一字就腰斩 | `SPELL_CAST` 缺少 `side === 0` 守卫；高光配音缺保护冷却窗 | 敌方施法禁播我方配音；[sound.ts](../../web/src/sound.ts) 中 `NORMAL` 优先级保持同字 `2800ms`、全局 `900ms` 冷却保护 | [procedural_audio_design.md](../design/procedural_audio_design.md) |
| iOS 真机或首次打开网页完全静音、激励视频返回后无声 | 浏览器/iOS WebAudio 自动播放策略使 `AudioContext` 处于 `suspended` | 绑定首次用户手势及切回前台时调用 `unlock()` 执行 `ctx.resume()`；核查右上角静音钮 `aria-pressed` 状态 | [procedural_audio_design.md](../design/procedural_audio_design.md) |
| `?arena=` 分享链接导入静默失败或返回 `null` | Payload 超 `500` 字节 UTF-8 上限、非 `v: 1`、单位数 `0` 或 `>5`、总墨力 `>30`，或含非法 JSON/法术字 | 按 [profile.ts](../../web/src/profile.ts) 契约校验 `v/u/s` 字段与墨力预算（T1=3、T2=6、T3=10）；跑 `npx vitest run tests/web_profile_security.test.ts` | [web_vertical_slice.md](../architecture/web_vertical_slice.md) |
| `localStorage` 存档被篡改导致段位/墨玉异常或 `activeDays` 暴增 | 客户端本地存储可被手动修改，未做字段清洗与长度截断 | 依赖 `WebProfileService` 清洗逻辑（如 `activeDays` 截断上限 `30`、`MAX_WORD_LEVEL = 10`）；改动存档结构后必跑 `npm test` | [web_vertical_slice.md](../architecture/web_vertical_slice.md) |

## 3. 工具链与字体裁剪

| 症状 / 报错 | 一句话根因 | 立即修复 / 验证命令 | 详述文档 |
| :--- | :--- | :--- | :--- |
| `错误: 未检测到 fonttools 库` | Python 环境未安装 `fonttools` 依赖 | 执行 `pip install fonttools` 后重跑 `python3 tools/subset_font.py --font raw_assets/<字体>.ttf` | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| `FileNotFoundError: 未找到指定的配置文件` 或找不到 `words.json` | 传参路径错误，或未在仓库根目录运行导致默认候选路径未命中 | `cd` 到 `ink-word-duel/` 根目录执行，或显式传 `--config assets/main_bundle/configs/words.json` | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| 输出警告 `当前字体超出 160 KB 预算`（或高于目标 150 KB 线） | 源书法字体笔画锚点复杂，或误开了 `--include-names` 打入图鉴全名 | 关闭 `--include-names` 改用系统字体显示图鉴说明，或换用更精简的 OFL 商用楷书/行书母版，复查旁路 `.manifest.json` 体积 | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| 运行时报 `源字体缺失以下字符字形` | 选用的开源字体缺部分生僻合体字或角标符号 | 更换 CJK 覆盖更全的 OFL 字体母版，或检查 `.manifest.json` 的 `missing_glyphs` 列表逐字补齐 | [simulation_and_tooling.md](./simulation_and_tooling.md) |
| Cocos 与 Web 端显示字体字符集不同步（出现回退宋体/豆腐块） | 新增汉字或 UI 固定文案后未重新运行字体子集化，或未同步 `CORE_UI_TEXT` | 更新 [subset_font.py](../../tools/subset_font.py) 的 `CORE_UI_TEXT` 后重跑生成 `assets/main_bundle/fonts/subset_calligraphy.ttf`，双端共用同一产物与 `.manifest.json` | [simulation_and_tooling.md](./simulation_and_tooling.md) |

## 4. 文档治理与门禁（`npm run qa:docs`）

| 症状 / 报错 | 一句话根因 | 立即修复 / 验证命令 | 详述文档 |
| :--- | :--- | :--- | :--- |
| `baseline_tag ≠ 最新 Tag` 或「基线 vX.Y」声明不一致 | `status` 文档、`AGENTS.md` 或 `docs/INDEX.md` 的基线 Tag 与最新 Git `v*` Tag 漂移 | 对齐三处基线声明；预发版本尚未打 Tag 时可临时加 `python3 tools/qa_docs_hygiene.py --allow-next-release` | [documentation_governance.md](./documentation_governance.md) |
| `活文档体积 >15360B 推荐值`（Warn）或 `>20480B 硬上限`（Error） | 单篇塞入多主题或原样粘贴了大段源码/数值表 | 按主题拆篇或把实现细节替换为契约 + 源码相对路径链接；`wc -c <file>` 复核后重跑 `npm run qa:docs` | [documentation_governance.md](./documentation_governance.md) |
| `含禁用字样`（本机用户目录前缀、本地 `file` 协议、脑区或 `scratch` 目录路径） | 活文档或 `plans/active/`（含围栏代码块内）出现带斜杠的本机/临时路径 | 改写为仓库相对路径；描述治理红线时用中文表述（如「会话暂存目录」「本地 `file` 协议」），避免字面命中 | [documentation_governance.md](./documentation_governance.md) |
| `链接目标不存在` / `锚点不存在` / `越出仓库根` | 文件重命名或迁移后未同步相对链接，或跨文件 `#anchor` 拼写与 GitHub slug 不符 | 按报错行号修正相对路径，避免非必要的跨文件锚点；跑 `npm run qa:docs` 清零 | [documentation_governance.md](./documentation_governance.md) |
| `active 活文档未被 docs/INDEX.md 链接` | 新增 `active` 活文档后未登记到总索引（Single-Writer 遗漏） | 由协调者在 [INDEX.md](../INDEX.md) 补齐路由链接；若为待淘汰文档，改 `status: deprecated` 并补 `superseded_by` | [documentation_governance.md](./documentation_governance.md) |
| `目录必须包含 README.md`（`archive/` 或 `plans/completed/`） | 新建了归档/完成隔离目录但未放置 TTL 台账说明文件 | 在对应目录补齐 `README.md`（登记来源 Tag、保留理由与淘汰窗口），再跑 `npm run qa:docs` | [documentation_governance.md](./documentation_governance.md) |
| `last_verified 距今 >90 天` 或 `代码块缺少语言标注`（Warn） | 活文档超 90 天未复核，或围栏代码块漏写语言（`bash`/`ts`/`text` 等） | 核实文档内容与代码一致后刷新 `last_verified`；补齐代码块语言标记，必要时用 `python3 tools/qa_docs_hygiene.py --strict` 校验零告警 | [documentation_governance.md](./documentation_governance.md) |

---
id: design-procedural_audio_design
title: 程序化水墨音效设计（WebAudio 合成 + 国风配音）
category: design
status: active
last_verified: 2027-01-01
when_to_read:
  - 调整/新增音效、改声学参数、节流冷却或并发上限
  - 排查 iOS/小游戏 AudioContext 挂起、无声、爆音问题
  - 在视图层新增音效接线点，或对齐 Cocos 与 Web 两端音效差异
  - 评估是否引入外部音频样本（首包预算）
keywords: [procedural audio, WebAudio, SoundJuiceService, pentatonic, pink noise, voice, 程序化音效, 五声音阶, 配音]
ssot_for: 七大水墨音效的声学配方与设计意图、音频架构与平台自愈策略、音效接线点契约、Cocos 与 Web 两端实现差异
---

# 程序化水墨音效设计

> **结论**：全部战斗/UI 音效由 WebAudio 在运行时合成，**零外部音效文件**（首包预算省下传统 mp3/ogg 的约 250～350KB），仅 14 句国风吟诵配音走 `remote_bundle` 远程加载。Cocos 端实现为 [SoundJuiceService.ts](../../assets/scripts/view/SoundJuiceService.ts)，Web 端为 [sound.ts](../../web/src/sound.ts)（同一套配方，参数略有差异，见第七章）。**具体数值以源码为唯一真源，本文只保留设计意图与关键摘要。**

## 一、设计动机与架构

Cocos 标准 `AudioSource.playOneShot` 在部分小游戏真机容器内难以对单次音效做实时变调（Pitch Shifting），且压缩音效仍占首包预算。因此采用「WebAudio 物理包络实时合成 + 可选极小样本叠层」。三大支柱：

1. **五声音阶连合升调**：`JuiceManager.nextComboPitch()` 返回的倍率自动吸附到宫商角徵羽，叠二倍频泛音，呈现玉磬/古琴爬音，避免线性拉高正弦波的电子刺耳感。
2. **一次预烘焙粉红噪声池**：初始化时合成 0.4 秒单声道粉红噪声 `AudioBuffer`（约 70KB 内存，不占首包），挥砍/擦纸/印章瞬态全部复用同一块 Buffer + 动态带通滤波扫频，运行期零重复分配、防 GC。
3. **静音自愈与防破音限流**：每类音效有最小触发间隔与全局并发声部上限；前后台切换自动恢复被挂起的 `AudioContext`。

```mermaid
flowchart LR
  subgraph View[视图层触发点]
    JM[JuiceManager] --> SJ
    TN[InkTileNode] --> SJ
    BSC[BattleSceneController] --> SJ
    HSC[HomeSceneController] --> SJ
  end
  SJ[SoundJuiceService\n单例 ensureInstance] --> MG[masterGain]
  SJ --> NB[共享粉红噪声 Buffer]
  NB --> BPF[BiquadFilter 带通扫频] --> ENV[Gain 包络] --> MG
  SJ --> OSC[Oscillator + Gain 包络] --> MG
  MG --> DEST[ctx.destination]
  SJ -.可选.-> HY[AudioSource.playOneShot 微样本]
  SJ --> VC[VoiceChannel AudioSource\n14 句配音 remote_bundle]
```

要点（以 Cocos 端为准）：

- **单例与懒加载**：`SoundJuiceService.ensureInstance()` 零配置创建跨场景常驻节点（`director.addPersistRootNode`），无需在场景里手动摆节点。
- **跨端 AudioContext 优先级**：`wx.createWebAudioContext` → `tt.createWebAudioContext` / `tt.getAudioContext` → 标准 `AudioContext`/`webkitAudioContext`；初始化失败降级为仅可选 `AudioSource`（不抛错）。
- **节点回收**：每个合成声部 `onended` 自动 `disconnect` 源与下游节点。
- **静音**：`setMuted/toggleMute/getMuted`，持久化键 `ink_word_duel_mute_v1`（`sys.localStorage`）；静音时 `masterGain` 置 `0.0001` 并停止配音通道。
- **iOS 侧边静音键穿透**：微信/抖音环境调用 `setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: true })`。
- **首触解锁**：`unlockAudioContext()` 在 `ctx.state === 'suspended'` 时 `resume()`；任何音效触发与 `playVoice` 内部都会先调用它。

## 二、声学配方表（七大音效）

数值摘自 Cocos 端 `SoundJuiceService.ts`，`heavy`/权重参数会改变时长与增益。节流冷却为同类音效最小触发间隔。

| 接口 | 触发场景 | 物理合成模型与频段包络 | 节流 |
| --- | --- | --- | --- |
| `playComboMerge(pitch, tier)` | 砚台 1+1 合字成功、图鉴升阶 | 声部 A：三角波古琴基音（起音 ×1.012 张力下滑至基频，0.29s 衰减）；声部 B：八度正弦玉磬泛音（0.14s）。三阶字叠 `playCinnabarStamp('HEAVY')`，否则叠 22ms 宣纸触碰噪声（1950→900Hz） | 25 ms |
| `playBrushSlash(heavy)` | 棋子蓄力前冲挥砍 | 粉红噪声 + 带通 Q=2.2 指数扫频：普通 2150→380Hz（约 92ms），heavy 1650→280Hz（约 135ms）；每次 ±7% 随机速率/频率微扰，避免多个【众】同挥产生机械相位叠加 | 35 ms |
| `playInkHit(heavy)` | 攻击命中（配合 40ms 顿帧） | 正弦鼓膜下潜：普通 172→48Hz（68ms）/heavy 148→36Hz（110ms）+ 42ms 带通浓墨飞溅（1600→620Hz） | 30 ms |
| `playCinnabarStamp(weight)` | 三阶字降世、镇纸护印、结算大印 | 层 1 三角波石印下潜：NORMAL 136→40Hz；HEAVY/VICTORY 118→31Hz（VICTORY 更长）。层 2 宣纸脆响噪声（2400→880Hz）。层 3（仅 HEAVY/VICTORY）青铜五度钟磬共鸣：C3+G3，VICTORY 再叠 E4，尾音 0.36s/0.52s | 55 ms |
| `playInkDroplet()` | 墨池抽字 / 墨玉入账 / 图鉴拓印 | 经典水滴气泡上扬啁啾：正弦 385→1040Hz，62ms 极速收尾 | 35 ms |
| `playPaperDecompose()` | 汉字阵亡拆偏旁拓印 | 高频柔化粉红噪声（3100→1150Hz，Q=1.5，约 105ms）模拟干墨撕裂散落 | 45 ms |
| `playUiTapOrBounce(isBounce)` | 按钮轻叩 / 非法落点归位 | 轻叩：正弦 620→360Hz（38ms）；弹性归位：330Hz 阶跃到 235Hz 的木鱼双音（85ms），提供无挫败感的弹性触觉暗示 | 30 ms |

`StampWeight = 'NORMAL' | 'HEAVY' | 'VICTORY'`：NORMAL 常规盖印；HEAVY 三阶神字与青铜镇纸护印；VICTORY 结算“大捷”大印（惜败用 NORMAL）。

## 三、五声音阶连合升调

- `nextComboPitch()`（[JuiceManager.ts](../../assets/scripts/view/JuiceManager.ts) 与 [main.ts](../../web/src/main.ts) 各一份同逻辑实现）：连合计数 4 秒无操作清零；`pitch = 1.0 + min(comboCount, 8) × 0.07`，即倍率 1.00 → 1.56。
- `quantizeToPentatonic = true`（默认）时：`step = round((pitch − 1) / 0.07)`，按下表取基频；`false` 则 `523.25 × clamp(pitch, 0.8, 2.2)` 线性连续变调（仅 Cocos 端提供该开关，Web 端固定吸附）。

| 步 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 音名 | C5 宫 | D5 商 | E5 角 | G5 徵 | A5 羽 | C6 | D6 | E6 | G6 | A6 |
| Hz | 523.25 | 587.33 | 659.25 | 783.99 | 880.0 | 1046.5 | 1174.66 | 1318.51 | 1567.98 | 1760.0 |

连合计数封顶 8，实际触达步 0～8；第 9 步为预留。

## 四、防爆音、限流与平台自愈（Cocos 端）

| 机制 | 规则 |
| --- | --- |
| 类别防抖 | `canTrigger(tag, minIntervalMs)`：按 tag 记录 `performance.now()`，间隔不足直接丢弃 |
| 并发声部上限 | `MAX_CONCURRENT_VOICES = 10`；`retainVoice(durationSec)` 计数 +1，`setTimeout` 到期 −1；达到上限的新音效被丢弃，防【众】方阵齐砍爆音 |
| 前后台自愈 | 监听 `Game.EVENT_SHOW` 与 `wx/tt.onShow`，未静音则 `unlockAudioContext()`，修复看完激励视频后 iOS 端 `AudioContext` 挂起无声 |
| 静音键穿透 | 见第一章 `setInnerAudioOption` |
| 降级 | `initWebAudioEngine` 捕获异常后 `ctx = null`，仅剩可选 `AudioSource` 微样本，不影响流程 |

## 五、国风吟诵配音通道（14 句）

- 资源：`assets/remote_bundle/voices/voice_*.mp3` 共 14 句 + `voices_manifest.json`：11 个三阶神字（众/坐/森/垚/焱/焚/淡/品/晶/昭/沼）+ `paperweight`（镇纸护印）/`victory`（大捷）/`defeat`（惜败）。键类型 `InkVoiceKey`（Cocos，见 [InkAssetManifest.ts](../../assets/scripts/view/InkAssetManifest.ts)）与 `WebVoiceKey`（Web，见 [assets.ts](../../web/src/assets.ts)）。
- **独占口播声道**：单一 `VoiceChannel` `AudioSource`，新句自动 `stop` 旧句，防叠音。`voiceVolume` 默认 0.92。
- **防重与保护**：NORMAL 优先级——同一键 2.4s（Web 2.8s）内不重播；距上一句配音不足 900ms 则丢弃（保护前一句核心不被腰斩）。`HIGH`（镇纸/大捷/惜败）跳过普通防抖，且在 Cocos 端资源尚未缓存时**异步加载完毕后立即补播**（NORMAL 仅预热缓存，不补播，避免延迟出戏）。
- **自动触发**：`playVoiceForWord(wordId)` 仅当词属于 11 个三阶神字时播报；仅己方（side 0）单位降世/施法时触发。
- **预热**：`preloadVoices()` → `InkAssetService.preloadRemoteBundle()` 后台静默预热（注意：当前视图层代码无调用方，见第八章）。

## 六、视图层接线点契约

接线原则：视图层只通过 `SoundJuiceService.ensureInstance().<api>()` 单行调用触发，**不在 View 内复制合成逻辑**。下表为当前已接线点（源码为准，行内函数名可全局检索）：

| 文件 | 触发时机 | 调用 |
| --- | --- | --- |
| [JuiceManager.ts](../../assets/scripts/view/JuiceManager.ts) | `playHitImpact` 末尾 | `playInkHit(heavy)` |
| 同上 | `playCinnabarMergeBurst`：取 `nextComboPitch()` 后 | `playComboMerge(pitch, tier>=3?3:tier===2?2:1)`，并返回 `pitch` |
| 同上 | 拓印阵亡偏旁到宣纸（`stampFallenRadicalOnPaper`） | `playPaperDecompose()` |
| [InkTileNode.ts](../../assets/scripts/view/InkTileNode.ts) | `playAttackStrike` 启动前冲 Tween 前（heavy = 三阶字） | `playBrushSlash(heavy)` |
| 同上 | `handleTouchEnd` 分支 3：非法落点弹性归位 | `playUiTapOrBounce(true)` |
| [BattleSceneController.ts](../../assets/scripts/view/BattleSceneController.ts) | `onClickDrawInkRoot` 抽到字根 | `playInkDroplet()` |
| 同上 | `handleSimEvent` 收到 `PAPERWEIGHT_SLAM` | `playCinnabarStamp('HEAVY')` + `playVoice('paperweight','HIGH')` |
| 同上 | 结算大印（`presentMatchSettlement`） | `playCinnabarStamp(isWin?'VICTORY':'NORMAL')` + `playVoice(isWin?'victory':'defeat','HIGH')` |
| 同上 | 己方三阶单位降世 / 施法（side 0） | `playVoiceForWord(wordId)` |
| [HomeSceneController.ts](../../assets/scripts/view/HomeSceneController.ts) | 图鉴「研习升阶」成功、「初见拓印」领取 | `playInkDroplet()` |

Web 端的接线在 [main.ts](../../web/src/main.ts) 内以 `this.sound.*` 直接调用（`handleSimEvent`、`completeBenchMerge`、`bindUiEvents` 等），并在所有用户手势入口先 `this.sound.unlock()`。

## 七、Cocos 与 Web 两端实现差异

Web 的 `WebInkSoundEngine` 是同一配方的浏览器精简版，**不是逐参数镜像**。需要改音色时两端应同步评估。

| 维度 | Cocos `SoundJuiceService` | Web `WebInkSoundEngine` |
| --- | --- | --- |
| 总音量 / 配音音量 | 0.72 / 0.92（Inspector 可调） | 0.68 / 0.92（常量） |
| 节流冷却 | MERGE 25 · SLASH 35 · HIT 30 · STAMP 55 · DROPLET 35 · DECOMPOSE 45 · UI 30 ms | MERGE 25 · SLASH 40 · HIT 35 · STAMP 60 · DROP 35 · DECOMP 45 · UI 30 ms |
| 并发声部上限 / 节点回收 | 10 / `onended` 自动 disconnect | 无上限 / 无显式回收（依赖 `stop` 后浏览器 GC） |
| 连合升调 | 可开关五声音阶吸附 | 固定吸附 |
| 噪声声部 | 支持 `playbackRate` 随机微扰，Buffer 限幅 ±0.98 | 固定速率，无限幅；增益整体略低 |
| UI 轻叩 | 620→360Hz，弹性归位 330→235Hz 阶跃 | 轻叩 480→320Hz，弹性 340→220Hz（统一指数下滑） |
| 持久化静音 | 是（`ink_word_duel_mute_v1`） | **否**（刷新后恢复开声） |
| 触发门槛 | 未静音即可触发，内部 `unlock` | 需 `ctx.state === 'running'`；首次手势创建 `ctx` 时因仍为 `suspended` 可能丢弃第一声 |
| 微样本混合 / 小游戏适配 | 三个可选 `AudioClip` 槽 + 小游戏前后台自愈 | 无 |
| 配音 | `AudioSource`，按需异步加载 + 缓存，HIGH 补播 | `HTMLAudioElement` 池，首次 `playVoice` 才 `new Audio()`（`preload='auto'`），未做启动期预加载，HIGH 不补播 |

## 八、可选微样本混合与已知缺口

**可选微样本（上线前锦上添花）**：Inspector 有三个 `AudioClip` 槽——`optionalStampSample`（朱砂石印触纸瞬态，用于 `playCinnabarStamp`）、`optionalSlashSample`（毛笔挥砍，`playBrushSlash`）、`optionalPluckSample`（古琴泛音拨弦，`playComboMerge`）。建议素材：0.12 秒真实石印敲击单声道，22050Hz、48kbps MP3，体积约 6～9KB。样本经 `fallbackAudioSource.playOneShot` 与合成层同时叠放：真实高频瞬态 + 合成低频/五度共鸣，兼顾小包体与层次感；留空则全程纯合成。

**已知缺口（以代码核对为准）**：

- Cocos 视图层无 `toggleMute()`、`unlockAudioContext()`、`preloadVoices()` 的调用方：静音按钮 UI 与配音启动预热尚未接入（接口已备）；`playCinnabarStamp` 等内部已隐式调用 `unlock`。
- 听感受手机扬声器频响影响，需真机调 `masterVolume` 或样本槽微调；合成音效尚无自动化/听感回归，仅靠人工试听。
- Web 端无配音预加载与静音持久化（见第七章），首次三阶字降世的配音存在网络首包延迟。

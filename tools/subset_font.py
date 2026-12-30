#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
《一字千军》书法字体极小子集裁剪工具 (tools/subset_font.py)
依赖安装: pip install fonttools
用法示例:
  python3 tools/subset_font.py --font raw_assets/PangMenZhengDaoCuShuTi.ttf
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

try:
    from fontTools.subset import Options, Subsetter, load_font, save_font
except ImportError:
    print(
        "错误: 未检测到 fonttools 库，请先执行 `pip install fonttools` 安装。",
        file=sys.stderr,
    )
    sys.exit(1)

# 覆盖首页双一级入口、千字兵谱、设擂斗字、局内状态角标、加时死斗与结算印章的高频固定 UI 词库
CORE_UI_TEXT = (
    "一字千军破阵闯关设擂斗兵谱大捷惜败平局砚台墨池波次主帅将印"
    "神来之笔万能滴扩充镇纸护复活翻倍领取挑战应守三合绝杀无人"
    "排行榜今日残免广告试玩继续开始返回设置音效重开新纪录第级秒"
    "水墨大营玉研习升阶拓印活跃名帖未点亮初执墨客拆校尉参军翰林督帅宗师"
    "俸禄战利品阵位邀好友楚河汉界决胜死天火焚晕叛缚弱毒昼夜静调营盾塔符策"
)

# 基础数字与角标符号（保持极简）
ASCII_AND_SYMBOLS = "0123456789+-×/%:·！？，、【】（）★ "


def find_words_json(custom_path: str | None) -> Path:
    if custom_path:
        p = Path(custom_path).resolve()
        if p.exists():
            return p
        raise FileNotFoundError(f"未找到指定的配置文件: {p}")

    repo_root = Path(__file__).resolve().parent.parent
    candidates = [
        repo_root / "assets/main_bundle/configs/words.json",
        repo_root / "assets/main_bundle/words.json",
        repo_root / "words.json",
    ]
    for c in candidates:
        if c.exists():
            return c
    raise FileNotFoundError("未找到 words.json，请通过 --config 指定路径。")


def collect_required_chars(words_json_path: Path, include_full_names: bool) -> dict[str, set[str]]:
    data = json.loads(words_json_path.read_text(encoding="utf-8"))

    combat_ids: set[str] = set()
    tag_chars: set[str] = set()
    name_chars: set[str] = set()

    all_entries = list(data.get("roots", [])) + list(data.get("synthesized", []))
    expansion = data.get("optionalExpansion", {})
    if isinstance(expansion, dict):
        all_entries.extend(expansion.get("words", []))

    for item in all_entries:
        wid = item.get("id", "")
        combat_ids.update(wid)

        for ch in item.get("tagLabel", ""):
            tag_chars.add(ch)

        decomp = item.get("decomposeInto")
        if isinstance(decomp, list):
            for part in decomp:
                combat_ids.update(str(part))

        if include_full_names:
            for ch in item.get("name", ""):
                name_chars.add(ch)

    for rec in data.get("recipes", []):
        combat_ids.update(rec.get("partA", ""))
        combat_ids.update(rec.get("partB", ""))
        combat_ids.update(rec.get("resultId", ""))

    ui_chars = set(CORE_UI_TEXT)
    symbol_chars = set(ASCII_AND_SYMBOLS)

    return {
        "combat_ids": combat_ids,
        "tag_chars": tag_chars,
        "name_chars": name_chars,
        "ui_chars": ui_chars,
        "symbols": symbol_chars,
    }


def check_missing_glyphs(font, target_chars: set[str]) -> list[str]:
    cmap = font.getBestCmap() or {}
    missing = []
    for ch in sorted(target_chars):
        if ch.strip() and ord(ch) not in cmap:
            missing.append(ch)
    return missing


def build_subset_ttf(
    source_font_path: Path,
    output_font_path: Path,
    target_chars: set[str],
    budget_kb: int,
) -> dict[str, object]:
    orig_size_kb = source_font_path.stat().st_size / 1024.0
    font = load_font(str(source_font_path), Options())

    missing_chars = check_missing_glyphs(font, target_chars)

    options = Options()
    # 微信/抖音小游戏 wx.loadFont 仅支持标准 TTF，切勿设置 flavor='woff2'
    options.flavor = None
    options.hinting = False
    options.desubroutinize = True
    options.notdef_outline = True
    options. recommended_glyphs = True
    # 剥离单字渲染不需要的签名表与复杂连字排版表，进一步压减数十 KB 体积
    options.drop_tables += ["DSIG", "GPOS", "GSUB", "kern", "hdmx", "VDMX", "LTSH", "PCLT"]
    # 保留字体版权声明元数据，符合 OFL 等开源商用字体合规要求
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.name_legacy = True
    options.name_languages = ["*"]

    subsetter = Subsetter(options=options)
    subsetter.populate(text="".join(sorted(target_chars)))
    subsetter.subset(font)

    output_font_path.parent.mkdir(parents=True, exist_ok=True)
    save_font(font, str(output_font_path), options)
    font.close()

    out_size_kb = output_font_path.stat().st_size / 1024.0
    compression_ratio = (1.0 - out_size_kb / orig_size_kb) * 100.0 if orig_size_kb > 0 else 0.0

    return {
        "source_font": str(source_font_path),
        "output_font": str(output_font_path),
        "original_size_kb": round(orig_size_kb, 2),
        "subset_size_kb": round(out_size_kb, 2),
        "saved_percent": round(compression_ratio, 2),
        "total_unique_chars": len(target_chars),
        "within_budget": out_size_kb <= budget_kb,
        "missing_glyphs": missing_chars,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="《一字千军》首包书法字体子集裁剪脚本")
    parser.add_argument("--font", required=True, help="源开源商用书法 TTF 字体路径")
    parser.add_argument("--config", default=None, help="words.json 路径（默认自动检索）")
    parser.add_argument(
        "--out",
        default="assets/main_bundle/fonts/subset_calligraphy.ttf",
        help="输出子集 TTF 路径",
    )
    parser.add_argument(
        "--include-names",
        action="store_true",
        help="是否将图鉴全名（如‘双生轻步兵’）也打入首包书法字体（默认图鉴说明走系统默认字体以省空间）",
    )
    parser.add_argument("--budget-kb", type=int, default=160, help="首包字体体积告警上限 (KB)")
    args = parser.parse_args()

    source_font = Path(args.font).resolve()
    if not source_font.exists():
        print(f"错误: 找不到源字体文件 {source_font}", file=sys.stderr)
        sys.exit(1)

    words_json = find_words_json(args.config)
    groups = collect_required_chars(words_json, args.include_names)

    merged_chars: set[str] = set()
    for s in groups.values():
        merged_chars.update(s)

    output_font = Path(args.out).resolve()
    report = build_subset_ttf(source_font, output_font, merged_chars, args.budget_kb)

    manifest_path = output_font.with_suffix(".manifest.json")
    manifest_payload = {
        **report,
        "breakdown": {k: len(v) for k, v in groups.items()},
        "charset_preview": "".join(sorted(merged_chars)),
    }
    manifest_path.write_text(json.dumps(manifest_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    print("=" * 72)
    print(f"《一字千军》子集书法字体生成完毕")
    print(f"  • 扫描配置: {words_json}")
    print(
        f"  • 字符构成: 战斗字 {len(groups['combat_ids'])} | 角标字 {len(groups['tag_chars'])} "
        f"| 首屏UI字 {len(groups['ui_chars'])} | 符号数字 {len(groups['symbols'])}"
        + (f" | 图鉴名 {len(groups['name_chars'])}" if args.include_names else "")
    )
    print(f"  • 去重总字数: {report['total_unique_chars']} 字")
    print(
        f"  • 体积压缩: {report['original_size_kb']} KB  →  {report['subset_size_kb']} KB "
        f"(缩减 {report['saved_percent']}%)"
    )
    print(f"  • 输出路径: {output_font}")
    if report["missing_glyphs"]:
        print(f"  ⚠️ 警告: 源字体缺失以下字符字形: {''.join(report['missing_glyphs'])}")
    if not report["within_budget"]:
        print(f"  ⚠️ 警告: 当前字体超出 {args.budget_kb} KB 预算，建议换用锚点更精简的楷书/行书母版或关闭 --include-names")
    else:
        print(f"  ✅ 首包字体体积符合 {args.budget_kb} KB 预算阈值（请确保源字体具备 OFL 等免费商用授权）")
    print("=" * 72)


if __name__ == "__main__":
    main()

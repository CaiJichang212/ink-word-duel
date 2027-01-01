#!/usr/bin/env python3
"""《一字千军》文档卫生门禁（仅依赖 Python 3 标准库）。

检查项：
  1 体量        根 AGENTS.md 与 L2 活文档的字节/行数上限
  2 Frontmatter 8 字段、category/目录一致、id 唯一、status、last_verified、标题层级、代码块语言
  3 INDEX 覆盖  全部 active 活文档必须被 docs/INDEX.md 链接
  4 卫生        docs 根目录白名单、snake_case 文件名、.DS_Store、图片体量、README 要求
  5 链接        相对链接目标/锚点存在、不越界；活文档与 plans/active 禁止本机路径字样
  6 基线 Tag    status 文档 baseline_tag 与最新 v* Tag、AGENTS.md/INDEX.md「基线 vX.Y」一致

退出码：存在 Error -> 1；仅 Warning -> 0（加 --strict 则 Warning 也返回 1）。
用法：python3 tools/qa_docs_hygiene.py [--root DIR] [--expected-tag vX.Y]
                                       [--allow-next-release] [--strict]
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path
from urllib.parse import unquote

# ----------------------------------------------------------------- 常量
LIVE_CATEGORIES = ("design", "architecture", "decisions", "workflows", "status")
DOCS_ROOT_DIRS = set(LIVE_CATEGORIES) | {"plans", "archive"}
DOCS_ROOT_FILES = {"INDEX.md"}
REQUIRED_FIELDS = (
    "id", "title", "category", "status", "last_verified",
    "when_to_read", "keywords", "ssot_for",
)
VALID_STATUS = {"active", "deprecated"}
NAME_EXEMPT_STEMS = {"INDEX", "README", "AGENTS"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
STATUS_DOC = "docs/status/current_milestone_and_backlog.md"
FORBIDDEN_TOKENS = ("/Users/", "file://", "brain/", "scratch/")

AGENTS_WARN_BYTES = 7200
AGENTS_ERR_BYTES = 8192
AGENTS_ERR_LINES = 100
LIVE_WARN_BYTES = 15360
LIVE_ERR_BYTES = 20480
STALE_DAYS = 90
PNG_WARN_BYTES = int(1.5 * 1024 * 1024)
IMG_DIR_WARN_BYTES = 12 * 1024 * 1024

SNAKE_RE = re.compile(r"^[a-z0-9]+(?:_[a-z0-9]+)*$")
EXT_RE = re.compile(r"^[a-z0-9]+$")
FENCE_RE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
HEADING_RE = re.compile(r"^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*$")
REFDEF_RE = re.compile(r"^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*(<[^>]*>|\S+)")
SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.\-]*:")
BASELINE_RE = re.compile(r"基线(?:\s*Tag)?\s*[:：]?\s*`?(v\d+(?:\.\d+)*)`?")
TAG_RE = re.compile(r"^v\d+(?:\.\d+)*$")
INLINE_CODE_RE = re.compile(r"(`+)(?:(?!\1).)+?\1")


class Report:
    def __init__(self) -> None:
        self.items: list[tuple[str, str, int, str]] = []  # (level, path, line, msg)

    def error(self, path: str, line: int, msg: str) -> None:
        self.items.append(("ERROR", path, line, msg))

    def warn(self, path: str, line: int, msg: str) -> None:
        self.items.append(("WARN", path, line, msg))

    def level(self, exempt: bool):
        return self.warn if exempt else self.error

    def count(self, level: str) -> int:
        return sum(1 for i in self.items if i[0] == level)


# ----------------------------------------------------------------- 工具函数
def rel(root: Path, p: Path) -> str:
    try:
        return p.relative_to(root).as_posix()
    except ValueError:
        return p.as_posix()


def read_text(p: Path) -> str:
    return p.read_text(encoding="utf-8", errors="replace")


def ver_tuple(tag: str) -> tuple[int, ...]:
    return tuple(int(x) for x in tag.lstrip("v").split("."))


def scan_lines(text: str):
    """逐行产出 (行号, 行文本, in_fence, fence_info)。

    围栏开/闭标记行本身 in_fence=True；仅"开标记行"的 fence_info 为字符串
    （info string，可为空串），其余行为 None。Frontmatter 行被跳过。
    """
    lines = text.splitlines()
    start = 0
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                start = i + 1
                break
    fence_char = ""
    fence_len = 0
    for idx in range(start, len(lines)):
        line = lines[idx]
        m = FENCE_RE.match(line)
        if not fence_char:
            if m and not (m.group(1)[0] == "`" and "`" in m.group(2)):
                fence_char, fence_len = m.group(1)[0], len(m.group(1))
                yield idx + 1, line, True, m.group(2).strip()
            else:
                yield idx + 1, line, False, None
        else:
            if m and m.group(1)[0] == fence_char and len(m.group(1)) >= fence_len \
                    and not m.group(2).strip():
                fence_char, fence_len = "", 0
            yield idx + 1, line, True, None


def parse_frontmatter(text: str):
    """返回 (dict|None, {key: 行号}, 错误信息|None)。仅支持 key: value / key: + '- item' 列表。"""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return None, {}, "文件首行不是 `---`，缺少 Frontmatter"
    end = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end = i
            break
    if end is None:
        return None, {}, "Frontmatter 未以 `---` 闭合"
    data: dict = {}
    where: dict = {}
    key = None
    for i in range(1, end):
        raw = lines[i]
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        m = re.match(r"^([A-Za-z_][\w\-]*):[ \t]*(.*)$", raw)
        if m and not raw.startswith((" ", "\t")):
            key, val = m.group(1), m.group(2).strip()
            where[key] = i + 1
            if val == "":
                data[key] = []
            elif val.startswith("[") and val.endswith("]"):
                data[key] = [x.strip().strip("'\"") for x in val[1:-1].split(",") if x.strip()]
            else:
                data[key] = val.strip("'\"")
        elif key is not None and raw.strip().startswith("- "):
            if not isinstance(data.get(key), list):
                data[key] = [] if data.get(key) in ("", None) else [data[key]]
            data[key].append(raw.strip()[2:].strip().strip("'\""))
        elif key is not None and (raw.startswith((" ", "\t"))) and isinstance(data.get(key), str):
            data[key] = (data[key] + " " + raw.strip()).strip()
    return data, where, None


def github_slug(heading: str) -> str:
    t = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)
    t = re.sub(r"<[^>]+>", "", t)
    t = t.replace("`", "").replace("*", "").replace("~~", "")
    t = t.strip().lower()
    out = []
    for ch in t:
        if ch == " " or ch == "\t":
            out.append("-")
        elif ch in "-_":
            out.append(ch)
        elif unicodedata.category(ch)[0] in "LNM":
            out.append(ch)
    return "".join(out)


_slug_cache: dict[Path, set[str]] = {}


def file_slugs(p: Path) -> set[str]:
    if p in _slug_cache:
        return _slug_cache[p]
    slugs: set[str] = set()
    seen: dict[str, int] = {}
    for _, line, in_fence, _info in scan_lines(read_text(p)):
        if in_fence:
            continue
        m = HEADING_RE.match(line)
        if not m:
            continue
        title = re.sub(r"[ \t]+#+$", "", m.group(2))
        base = github_slug(title)
        n = seen.get(base, 0)
        slugs.add(base if n == 0 else f"{base}-{n}")
        seen[base] = n + 1
    _slug_cache[p] = slugs
    return slugs


def extract_links(text: str):
    """产出 (行号, 目标)；忽略围栏代码块与行内代码。"""
    for lineno, line, in_fence, _ in scan_lines(text):
        if in_fence:
            continue
        m = REFDEF_RE.match(line)
        if m:
            yield lineno, m.group(2).strip("<>")
            continue
        scrub = INLINE_CODE_RE.sub(lambda mm: " " * len(mm.group(0)), line)
        pos = 0
        while True:
            i = scrub.find("](", pos)
            if i < 0:
                break
            j = i + 2
            while j < len(scrub) and scrub[j] in " \t":
                j += 1
            if j < len(scrub) and scrub[j] == "<":
                k = scrub.find(">", j)
                dest = scrub[j + 1:k] if k > 0 else ""
                pos = (k if k > 0 else j) + 1
            else:
                depth, k = 0, j
                while k < len(scrub):
                    c = scrub[k]
                    if c in " \t":
                        break
                    if c == "(":
                        depth += 1
                    elif c == ")":
                        if depth == 0:
                            break
                        depth -= 1
                    k += 1
                dest = scrub[j:k]
                pos = k
            if dest:
                yield lineno, dest


# ----------------------------------------------------------------- 文档枚举
def is_exempt_link_path(relpath: str) -> bool:
    return relpath.startswith("docs/archive/") or relpath.startswith("docs/plans/completed/")


def live_docs(root: Path) -> list[Path]:
    out: list[Path] = []
    for cat in LIVE_CATEGORIES:
        d = root / "docs" / cat
        if d.is_dir():
            out.extend(sorted(d.rglob("*.md")))
    return out


def latest_git_tag(root: Path):
    if not (root / ".git").exists():
        return None
    try:
        r = subprocess.run(
            ["git", "-C", str(root), "tag", "--list", "v*", "--sort=-v:refname"],
            capture_output=True, text=True, timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if r.returncode != 0:
        return None
    for t in r.stdout.split():
        if TAG_RE.match(t):
            return t
    return None


# ----------------------------------------------------------------- 检查 1：体量
def check_size(root: Path, rep: Report, docs: list[Path]) -> None:
    ag = root / "AGENTS.md"
    if not ag.is_file():
        rep.error("AGENTS.md", 0, "根 AGENTS.md 不存在")
    else:
        size = ag.stat().st_size
        nlines = len(read_text(ag).splitlines())
        if nlines > AGENTS_ERR_LINES:
            rep.error("AGENTS.md", nlines, f"行数 {nlines} > {AGENTS_ERR_LINES}")
        if size > AGENTS_ERR_BYTES:
            rep.error("AGENTS.md", 0, f"体积 {size}B > {AGENTS_ERR_BYTES}B 硬上限")
        elif size > AGENTS_WARN_BYTES:
            rep.warn("AGENTS.md", 0, f"体积 {size}B > {AGENTS_WARN_BYTES}B 推荐值")
    for p in docs:
        size = p.stat().st_size
        r = rel(root, p)
        if size > LIVE_ERR_BYTES:
            rep.error(r, 0, f"活文档体积 {size}B > {LIVE_ERR_BYTES}B 硬上限，请按主题拆篇")
        elif size > LIVE_WARN_BYTES:
            rep.warn(r, 0, f"活文档体积 {size}B > {LIVE_WARN_BYTES}B 推荐值")


# ----------------------------------------------------------------- 检查 2：Frontmatter 与结构
def check_structure(root: Path, rep: Report, docs: list[Path], today: dt.date):
    """返回 {path: frontmatter dict}（仅成功解析者）。"""
    fms: dict[Path, dict] = {}
    ids: dict[str, str] = {}
    for p in docs:
        r = rel(root, p)
        text = read_text(p)
        data, where, err = parse_frontmatter(text)
        if err:
            rep.error(r, 1, err)
        else:
            fms[p] = data
            for f in REQUIRED_FIELDS:
                if f not in data or data[f] in ("", []):
                    rep.error(r, where.get(f, 1), f"Frontmatter 缺少或为空字段 `{f}`")
            cat_dir = p.relative_to(root / "docs").parts[0]
            cat = data.get("category")
            if cat and cat != cat_dir:
                rep.error(r, where.get("category", 1), f"category `{cat}` 与所在目录 `{cat_dir}` 不一致")
            did = data.get("id")
            if did:
                if did in ids:
                    rep.error(r, where.get("id", 1), f"id `{did}` 与 {ids[did]} 重复")
                else:
                    ids[did] = r
            st = data.get("status")
            if st and st not in VALID_STATUS:
                rep.error(r, where.get("status", 1), f"status `{st}` 非法（仅 active/deprecated）")
            if st == "deprecated" and not data.get("superseded_by"):
                rep.error(r, where.get("status", 1), "deprecated 文档必须含 superseded_by")
            lv = data.get("last_verified")
            if lv:
                try:
                    d = dt.date.fromisoformat(str(lv))
                    age = (today - d).days
                    if age > STALE_DAYS:
                        rep.warn(r, where.get("last_verified", 1), f"last_verified 距今 {age} 天 > {STALE_DAYS}")
                    elif age < 0:
                        rep.warn(r, where.get("last_verified", 1), f"last_verified {lv} 晚于今天")
                except ValueError:
                    rep.error(r, where.get("last_verified", 1), f"last_verified `{lv}` 不是合法 YYYY-MM-DD 日期")
        check_headings_and_fences(r, text, rep)
    return fms


def check_headings_and_fences(r: str, text: str, rep: Report) -> None:
    prev = 0
    h1_count = 0
    for lineno, line, in_fence, info in scan_lines(text):
        if in_fence:
            if info == "":
                rep.warn(r, lineno, "代码块缺少语言标注")
            continue
        m = HEADING_RE.match(line)
        if not m:
            continue
        lvl = len(m.group(1))
        if lvl >= 4:
            rep.error(r, lineno, f"禁止 H4+ 标题（出现 H{lvl}）")
            continue
        if lvl == 1:
            h1_count += 1
            if h1_count > 1:
                rep.error(r, lineno, "存在多个 H1")
        if prev == 0 and lvl != 1:
            rep.error(r, lineno, f"首个标题应为 H1，实为 H{lvl}")
        elif prev and lvl > prev + 1:
            rep.error(r, lineno, f"标题跳级 H{prev} → H{lvl}")
        prev = lvl
    if h1_count == 0:
        rep.error(r, 1, "缺少 H1 标题")


# ----------------------------------------------------------------- 检查 3：INDEX 覆盖
def collect_link_targets(root: Path, md: Path) -> set[Path]:
    found: set[Path] = set()
    for _, dest in extract_links(read_text(md)):
        if SCHEME_RE.match(dest):
            continue
        path_part = unquote(re.split(r"[#?]", dest, 1)[0])
        if not path_part:
            continue
        base = root if path_part.startswith("/") else md.parent
        found.add(Path(os.path.normpath(base / path_part.lstrip("/"))))
    return found


def check_index(root: Path, rep: Report, docs: list[Path], fms: dict[Path, dict]) -> None:
    idx = root / "docs" / "INDEX.md"
    if not idx.is_file():
        rep.error("docs/INDEX.md", 0, "docs/INDEX.md 不存在")
        return
    linked = collect_link_targets(root, idx)
    for p in docs:
        fm = fms.get(p)
        if fm is None or fm.get("status") != "active":
            continue
        if Path(os.path.normpath(p)) not in linked:
            rep.error(rel(root, p), 0, "active 活文档未被 docs/INDEX.md 链接")


# ----------------------------------------------------------------- 检查 4：卫生
def check_hygiene(root: Path, rep: Report) -> None:
    docs = root / "docs"
    if not docs.is_dir():
        rep.error("docs", 0, "docs/ 目录不存在")
        return
    for child in sorted(docs.iterdir()):
        r = rel(root, child)
        if child.name == ".DS_Store":
            continue  # 统一在下方报告
        if child.is_dir():
            if child.name not in DOCS_ROOT_DIRS:
                rep.error(r, 0, f"docs 根目录不允许子目录 `{child.name}`（仅允许 {', '.join(sorted(DOCS_ROOT_DIRS))}）")
        elif child.name not in DOCS_ROOT_FILES and child.name != ".gitkeep":
            rep.error(r, 0, f"docs 根目录不允许文件 `{child.name}`（仅允许 INDEX.md）")
    for dirpath, dirnames, filenames in os.walk(docs):
        dirnames.sort()
        for fn in sorted(filenames):
            p = Path(dirpath) / fn
            r = rel(root, p)
            if fn == ".DS_Store":
                rep.error(r, 0, "禁止提交 .DS_Store")
                continue
            if fn == ".gitkeep":
                continue
            stem, ext = os.path.splitext(fn)
            if stem in NAME_EXEMPT_STEMS and ext == ".md":
                continue
            if not SNAKE_RE.match(stem) or not EXT_RE.match(ext.lstrip(".") or "-"):
                rep.error(r, 0, f"文件名 `{fn}` 不是小写 snake_case")
    active = docs / "plans" / "active"
    if active.is_dir():
        for p in sorted(active.rglob("*")):
            if p.is_file() and p.suffix.lower() == ".png" and p.stat().st_size > PNG_WARN_BYTES:
                rep.warn(rel(root, p), 0, f"PNG {p.stat().st_size / 1048576:.2f}MiB > 1.5MiB，请压缩")
        for sub in sorted(x for x in active.iterdir() if x.is_dir()):
            total = sum(f.stat().st_size for f in sub.rglob("*")
                        if f.is_file() and f.suffix.lower() in IMAGE_EXTS)
            if total > IMG_DIR_WARN_BYTES:
                rep.warn(rel(root, sub), 0, f"目录图片合计 {total / 1048576:.1f}MiB > 12MiB")
    for must in (docs / "archive", docs / "plans" / "completed"):
        if must.is_dir() and not (must / "README.md").is_file():
            rep.error(rel(root, must), 0, "目录必须包含 README.md（说明归档/完成区规则）")


# ----------------------------------------------------------------- 检查 5：链接
def link_scope(root: Path) -> list[Path]:
    files: list[Path] = []
    for name in ("AGENTS.md", "README.md"):
        if (root / name).is_file():
            files.append(root / name)
    docs = root / "docs"
    if docs.is_dir():
        files.extend(sorted(docs.rglob("*.md")))
    return files


def check_links(root: Path, rep: Report) -> None:
    root_res = os.path.normpath(root)
    for md in link_scope(root):
        r = rel(root, md)
        emit = rep.level(is_exempt_link_path(r))
        for lineno, dest in extract_links(read_text(md)):
            if SCHEME_RE.match(dest) or dest.startswith("//"):
                continue
            path_part, _, anchor = dest.partition("#")
            path_part = unquote(path_part.split("?", 1)[0])
            if path_part == "":
                target = md
            else:
                base = root if path_part.startswith("/") else md.parent
                target = Path(os.path.normpath(base / path_part.lstrip("/")))
                if not (str(target) == root_res or str(target).startswith(root_res + os.sep)):
                    emit(r, lineno, f"链接 `{dest}` 越出仓库根")
                    continue
                if not target.exists():
                    emit(r, lineno, f"链接目标不存在：`{dest}`")
                    continue
            if anchor and target.is_file() and target.suffix.lower() == ".md":
                if unquote(anchor).lower() not in file_slugs(target):
                    emit(r, lineno, f"锚点不存在：`{dest}`")
    # 禁用字样：活文档 + plans/active（围栏内也检查）
    scope = list(live_docs(root))
    pa = root / "docs" / "plans" / "active"
    if pa.is_dir():
        scope.extend(sorted(pa.rglob("*.md")))
    for md in scope:
        for i, line in enumerate(read_text(md).splitlines(), 1):
            for tok in FORBIDDEN_TOKENS:
                if tok in line:
                    rep.error(rel(root, md), i, f"含禁用字样 `{tok}`（本机路径/临时路径不得入库）")


# ----------------------------------------------------------------- 检查 6：基线 Tag
def check_baseline(root: Path, rep: Report, expected: str | None, allow_next: bool) -> None:
    status = root / STATUS_DOC
    baseline = None
    if not status.is_file():
        rep.error(STATUS_DOC, 0, "status 文档不存在")
    else:
        data, where, err = parse_frontmatter(read_text(status))
        if err or data is None:
            rep.error(STATUS_DOC, 1, f"无法解析 Frontmatter：{err}")
        else:
            baseline = data.get("baseline_tag")
            line = where.get("baseline_tag", 1)
            if not baseline:
                rep.error(STATUS_DOC, 1, "Frontmatter 缺少额外字段 baseline_tag")
            elif not TAG_RE.match(str(baseline)):
                rep.error(STATUS_DOC, line, f"baseline_tag `{baseline}` 格式非法（应为 vX.Y）")
                baseline = None
            elif expected:
                if baseline == expected:
                    pass
                elif allow_next and ver_tuple(baseline) > ver_tuple(expected):
                    rep.warn(STATUS_DOC, line, f"baseline_tag `{baseline}` 高于当前最新 Tag `{expected}`（--allow-next-release）")
                else:
                    rep.error(STATUS_DOC, line, f"baseline_tag `{baseline}` ≠ 最新 Tag `{expected}`")
    declared: dict[str, list[tuple[str, int]]] = {}
    for name in ("AGENTS.md", "docs/INDEX.md"):
        p = root / name
        if not p.is_file():
            continue
        for lineno, line, in_fence, _ in scan_lines(read_text(p)):
            if in_fence:
                continue
            for m in BASELINE_RE.finditer(line):
                declared.setdefault(m.group(1), []).append((name, lineno))
    if len(declared) > 1:
        for tag, locs in declared.items():
            for name, lineno in locs:
                rep.error(name, lineno, f"「基线 {tag}」声明与其他位置不一致（共出现 {sorted(declared)}）")
    elif declared:
        tag = next(iter(declared))
        ref = baseline or expected
        if ref and tag != ref and not (allow_next and ver_tuple(tag) > ver_tuple(ref) and baseline is None):
            for name, lineno in declared[tag]:
                rep.error(name, lineno, f"「基线 {tag}」与 {'baseline_tag' if baseline else '最新 Tag'} `{ref}` 不一致")


# ----------------------------------------------------------------- 主流程
def render(rep: Report) -> None:
    order = {"ERROR": 0, "WARN": 1}
    for level, path, line, msg in sorted(rep.items, key=lambda i: (order[i[0]], i[1], i[2], i[3])):
        loc = f"{path}:{line}" if line else path
        print(f"[{level}] {loc}  {msg}")


def run(root: Path, expected: str | None, allow_next: bool, strict: bool,
        today: dt.date | None = None, quiet: bool = False) -> int:
    today = today or dt.date.today()
    _slug_cache.clear()
    rep = Report()
    docs = live_docs(root)
    check_size(root, rep, docs)
    fms = check_structure(root, rep, docs, today)
    check_index(root, rep, docs, fms)
    check_hygiene(root, rep)
    check_links(root, rep)
    check_baseline(root, rep, expected, allow_next)
    if not quiet:
        render(rep)
        e, w = rep.count("ERROR"), rep.count("WARN")
        print(f"\n== 文档卫生汇总：{len(docs)} 篇活文档 | Error {e} | Warning {w}"
              f"{' | strict' if strict else ''} ==")
        print("PASS" if (e == 0 and not (strict and w)) else "FAIL")
    run.last_report = rep  # type: ignore[attr-defined]
    e, w = rep.count("ERROR"), rep.count("WARN")
    return 1 if (e or (strict and w)) else 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="《一字千军》文档卫生门禁")
    ap.add_argument("--root", default=str(Path(__file__).resolve().parent.parent), help="仓库根（默认脚本所在仓库）")
    ap.add_argument("--expected-tag", default=None, help="期望基线 Tag（省略则取 git 最新 v* Tag）")
    ap.add_argument("--allow-next-release", action="store_true", help="允许 baseline_tag 为尚未打出的下一个版本")
    ap.add_argument("--strict", action="store_true", help="Warning 也以非 0 退出")
    ap.add_argument("--today", default=None, help=argparse.SUPPRESS)
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    expected = args.expected_tag or latest_git_tag(root)
    if expected and not TAG_RE.match(expected):
        print(f"--expected-tag `{expected}` 格式非法（应为 vX.Y）", file=sys.stderr)
        return 2
    if not expected:
        print("[INFO] 无 git 或无 v* Tag，跳过 baseline_tag 与最新 Tag 的比对")
    else:
        print(f"[INFO] root={root} expected_tag={expected}")
    today = dt.date.fromisoformat(args.today) if args.today else None
    return run(root, expected, args.allow_next_release, args.strict, today)


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""静态盘点：主题补丁、跨文件选择器覆盖、!important / v=xxx 补丁层、组件家族、图标混用。

用法：python3 docs/frontend-audit/scripts/static_audit.py > docs/frontend-audit/scripts/out/static.md
只读 public/，输出精简 Markdown 摘要。
"""
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CSS = sorted((ROOT / "public/css").glob("*.css"))
JS = sorted(p for p in (ROOT / "public/js").rglob("*.js") if "xlsx" not in p.name)
HTML = [ROOT / "public/index.html"]

EMOJI = re.compile("[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F2FF\u2B50\u2B55\u23F0-\u23FA\u231A\u231B]")
GLYPH = re.compile("[←→↑↓↗↘↺↻×✕✖✓✔▸▾▴◂▶◀▼▲★☆♥♡•·…⋯⟳⇅⤓⬇⬆]")
COLOR_LIT = re.compile(r"#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(")


def strip_comments(s):
    return re.sub(r"/\*.*?\*/", "", s, flags=re.S)


def iter_rules(text):
    """粗略解析 CSS：返回 (selector_list, body, in_media) 元组；嵌套 @media 只展开一层。"""
    text = strip_comments(text)
    i, n, stack, sel_start = 0, len(text), [], 0
    out = []
    buf_start = 0
    while i < n:
        c = text[i]
        if c == "{":
            head = text[buf_start:i].strip()
            stack.append(head)
            buf_start = i + 1
        elif c == "}":
            if stack:
                head = stack.pop()
                body = text[buf_start:i]
                if not head.startswith("@"):
                    out.append((head, body, any(h.startswith("@media") for h in stack)))
            buf_start = i + 1
        elif c == ";" and (not stack or stack[-1].startswith("@media") or stack[-1].startswith("@supports")):
            buf_start = i + 1
        i += 1
    return out


def h(title):
    print(f"\n## {title}\n")


def main():
    print("# 静态盘点摘要（public/，脚本自动生成）")

    # 1. 主题
    h("1. 主题补丁：按文件统计 data-bnu-theme 选择器与写死颜色")
    print("| 文件 | dark 规则 | cool 规则 | warm 规则 | 写死颜色字面量（非主题规则内） | prefers-color-scheme |")
    print("|---|---|---|---|---|---|")
    for p in CSS:
        t = p.read_text(encoding="utf-8")
        rules = iter_rules(t)
        d = sum(1 for s, _, _ in rules if 'data-bnu-theme="dark"' in s or "data-bnu-theme='dark'" in s)
        c = sum(1 for s, _, _ in rules if 'data-bnu-theme="cool"' in s)
        w = sum(1 for s, _, _ in rules if 'data-bnu-theme="warm"' in s)
        lit = sum(len(COLOR_LIT.findall(b)) for s, b, _ in rules if "data-bnu-theme" not in s and not s.startswith(":root"))
        pcs = t.count("prefers-color-scheme")
        print(f"| {p.name} | {d} | {c} | {w} | {lit} | {pcs} |")

    # 写死颜色出现最多的选择器（非主题规则）
    h("1b. 写死颜色最多的选择器 Top 25（这些在暗色下最可能不跟随）")
    hot = []
    for p in CSS:
        for s, b, _ in iter_rules(p.read_text(encoding="utf-8")):
            if "data-bnu-theme" in s or s.startswith(":root"):
                continue
            k = len(COLOR_LIT.findall(b))
            if k:
                hot.append((k, p.name, s[:90].replace("\n", " ")))
    print("| 次数 | 文件 | 选择器 |\n|---|---|---|")
    for k, f, s in sorted(hot, reverse=True)[:25]:
        print(f"| {k} | {f} | `{s}` |")

    # 2. 跨文件选择器
    h("2. 同一选择器在多个 CSS 文件中定义（Top 40，按文件数）")
    where = defaultdict(set)
    for p in CSS:
        for s, _, in_media in iter_rules(p.read_text(encoding="utf-8")):
            for one in s.split(","):
                one = " ".join(one.split())
                if one and "data-bnu-theme" not in one:
                    where[one].add(p.name)
    multi = sorted(((len(v), k, sorted(v)) for k, v in where.items() if len(v) > 1), reverse=True)
    print(f"跨文件重复的选择器共 {len(multi)} 个。\n")
    print("| 文件数 | 选择器 | 文件 |\n|---|---|---|")
    for k, s, files in multi[:40]:
        print(f"| {k} | `{s[:80]}` | {', '.join(files)} |")

    # 2b. 补丁层
    h("2b. 补丁层：!important 与版本号注释")
    print("| 文件 | !important | `v=NNN`/`vNNN` 注释 | `覆盖`/`兜底`/`修复`/`hotfix` 注释 |")
    print("|---|---|---|---|")
    for p in CSS:
        t = p.read_text(encoding="utf-8")
        comments = " ".join(re.findall(r"/\*.*?\*/", t, flags=re.S))
        print(f"| {p.name} | {t.count('!important')} | {len(re.findall(r'v=?\\d{2,3}', comments))} | "
              f"{len(re.findall(r'覆盖|兜底|修复|hotfix|补丁', comments))} |")

    # 3. 组件家族
    h("3. 组件家族：按类名前缀统计不同实现（类名来自 CSS 定义）")
    classes = Counter()
    cls_files = defaultdict(set)
    for p in CSS:
        for s, _, _ in iter_rules(p.read_text(encoding="utf-8")):
            for cls in re.findall(r"\.([a-zA-Z][\w-]*)", s):
                classes[cls] += 1
                cls_files[cls].add(p.name)
    fams = {
        "弹窗/浮层": r"(modal|dialog|overlay|popup|popover|sheet|drawer|lightbox)",
        "确认/提示": r"(confirm|toast|snackbar|alert|notice|hint|tip)(?!e)",
        "空状态": r"empty",
        "加载": r"(skeleton|spinner|loading|shimmer)",
        "按钮": r"(^btn|-btn|btn-|button)",
        "标签/徽章/胶囊": r"(tag|badge|chip|pill)",
        "卡片": r"card",
        "页面标题区": r"(page-head|page-title|view-head|section-head|-header$|hero)",
        "列表行": r"(-row$|-item$|list-row|-row-)",
    }
    for fam, pat in fams.items():
        hits = sorted(c for c in classes if re.search(pat, c))
        roots = Counter(re.split(r"[-_]", c)[0] for c in hits)
        print(f"**{fam}**：{len(hits)} 个类，前缀根 {len(roots)} 种 —— "
              + "，".join(f"`{r}`×{n}" for r, n in roots.most_common(18)))
        print()

    # 3b. JS 中自建的弹窗/确认函数
    h("3b. JS 中自建浮层 / 确认 / toast 的实现入口")
    pat = re.compile(r"function\s+(\w*(?:[Mm]odal|[Dd]ialog|[Oo]verlay|[Cc]onfirm|[Tt]oast|[Pp]opup|[Dd]rawer|[Ss]heet)\w*)\s*\(")
    print("| 文件 | 函数 |\n|---|---|")
    for p in JS:
        names = pat.findall(p.read_text(encoding="utf-8"))
        if names:
            print(f"| {p.relative_to(ROOT / 'public/js')} | {', '.join(sorted(set(names)))[:300]} |")
    print()
    print("| 文件 | alert( | confirm( | prompt( | `<dialog` / showModal | createElement('div') + overlay 类 |")
    print("|---|---|---|---|---|---|")
    for p in JS + HTML:
        t = p.read_text(encoding="utf-8")
        a = len(re.findall(r"(?<![\w.])alert\(", t))
        c = len(re.findall(r"(?<![\w.])confirm\(", t))
        pr = len(re.findall(r"(?<![\w.])prompt\(", t))
        dl = t.count("<dialog") + t.count("showModal(")
        ov = len(re.findall(r"className\s*=\s*['\"][^'\"]*(overlay|modal|dialog)", t))
        if a + c + pr + dl + ov:
            print(f"| {p.name} | {a} | {c} | {pr} | {dl} | {ov} |")

    # 4. 图标
    h("4. 图标体系混用（JS + index.html）")
    print("| 文件 | 内联 `<svg` | emoji | 字符符号 | `<img` |\n|---|---|---|---|---|")
    glyph_all, emoji_all = Counter(), Counter()
    for p in JS + HTML:
        t = p.read_text(encoding="utf-8")
        e = EMOJI.findall(t)
        g = GLYPH.findall(t)
        emoji_all.update(e)
        glyph_all.update(g)
        sv, im = t.count("<svg"), t.count("<img")
        if e or g or sv or im:
            print(f"| {p.name} | {sv} | {len(e)} | {len(g)} | {im} |")
    print("\nemoji 频次：" + " ".join(f"{k}×{v}" for k, v in emoji_all.most_common(30)))
    print("\n字符符号频次：" + " ".join(f"{k}×{v}" for k, v in glyph_all.most_common(30)))

    # 5. 尺度
    h("5. 尺度：token 使用率 vs 写死值")
    allcss = "\n".join(strip_comments(p.read_text(encoding="utf-8")) for p in CSS)
    for prop, tok in (("font-size", "--fs-"), ("border-radius", "--radius"), ("box-shadow", "--shadow"),
                      ("z-index", None), ("transition", "--t-|--dur-")):
        vals = re.findall(rf"{prop}\s*:\s*([^;}}]+)", allcss)
        tokd = sum(1 for v in vals if tok and re.search(tok, v))
        print(f"- `{prop}`：{len(vals)} 处，用 token {tokd} 处（{(tokd * 100 // max(len(vals), 1))}%）")
    bps = Counter(re.findall(r"@media[^{]*?(max|min)-width\s*:\s*(\d+)px", allcss))
    print("\n断点：" + "，".join(f"{k[0]} {k[1]}×{v}" for k, v in sorted(bps.items(), key=lambda x: int(x[0][1]))))
    rm = allcss.count("prefers-reduced-motion")
    anim = len(re.findall(r"animation\s*:", allcss))
    print(f"\n`prefers-reduced-motion` 块 {rm} 个；`animation:` 声明 {anim} 处；`backdrop-filter` {allcss.count('backdrop-filter')} 处；"
          f"`linear-gradient`/`radial-gradient` {len(re.findall(r'(linear|radial)-gradient', allcss))} 处")


if __name__ == "__main__":
    sys.exit(main())

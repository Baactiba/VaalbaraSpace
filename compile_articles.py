"""Compile articles/*.txt into pre-rendered HTML inside articles/*.html.

Live HTTP/HTTPS pages also fetch and compile the .txt source dynamically via
scripts/article-compiler.js; running this script updates the baked static HTML
so file:// previews and initial page loads match the latest .txt files.
"""

from __future__ import annotations

import html
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
ARTICLES_DIR = ROOT_DIR / "articles"

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{page_title}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400..700;1,400..700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous">
  <link rel="stylesheet" href="../styles/theme.css">
</head>
<body>
  <header class="site-header">
    <div class="site-header-inner">
      <a class="site-brand" href="../index.html">VaalbaraSpace</a>
    </div>
  </header>

  <main class="container">
    <div class="article-topbar">
      <a class="btn-secondary" href="../index.html">
        <span class="mono" aria-hidden="true">&larr;</span>
        <span>Back</span>
      </a>
    </div>

    <article class="article-shell">
      <header class="article-header">
        <h1 id="article-title" class="article-title">{article_title}</h1>
      </header>

      <div id="article-content" class="article-body">
{article_body}
      </div>
    </article>
  </main>

  <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
  <script defer src="../scripts/article-compiler.js"></script>
  <script>
    window.addEventListener("DOMContentLoaded", function () {{
      if (window.ArticleCompiler) {{
        window.ArticleCompiler.hydrateArticle({{
          titleId: "article-title",
          bodyId: "article-content",
          sourceUrl: "./{txt_filename}"
        }});
      }}
    }});
  </script>
</body>
</html>
"""


def skip_whitespace(src: str, idx: int) -> int:
    while idx < len(src) and src[idx].isspace():
        idx += 1
    return idx


def read_braced_arg(src: str, start_idx: int) -> tuple[str, int] | None:
    i = skip_whitespace(src, start_idx)
    if i >= len(src) or src[i] != "{":
        return None
    i += 1
    depth = 1
    out: list[str] = []
    while i < len(src) and depth > 0:
        ch = src[i]
        if ch == "\\" and i + 1 < len(src) and src[i + 1] in ("{", "}"):
            out.append(ch + src[i + 1])
            i += 2
            continue
        if ch == "{":
            depth += 1
            out.append(ch)
        elif ch == "}":
            depth -= 1
            if depth > 0:
                out.append(ch)
        else:
            out.append(ch)
        i += 1
    return "".join(out), i


def format_math_fallback(tex: str) -> str:
    s = html.escape(tex.strip(), quote=True)
    s = re.sub(r"\^\{([^}]+)\}", r"<sup>\1</sup>", s)
    s = re.sub(r"_\{([^}]+)\}", r"<sub>\1</sub>", s)
    s = re.sub(r"\^([A-Za-z0-9])", r"<sup>\1</sup>", s)
    s = re.sub(r"_([A-Za-z0-9])", r"<sub>\1</sub>", s)
    return s


def render_inline(text: str) -> str:
    out: list[str] = []
    i = 0
    n = len(text)

    while i < n:
        if text[i : i + 2] == "$$":
            end = text.find("$$", i + 2)
            if end != -1:
                tex = text[i + 2 : end].strip()
                out.append(
                    f'<span class="math-display" data-tex="{html.escape(tex, quote=True)}">'
                    f"{format_math_fallback(tex)}</span>"
                )
                i = end + 2
                continue

        if text[i] == "$":
            end = i + 1
            while end < n:
                if text[end] == "\\" and end + 1 < n:
                    end += 2
                    continue
                if text[end] == "$":
                    break
                end += 1
            if end < n and text[end] == "$":
                tex = text[i + 1 : end].strip()
                out.append(
                    f'<span class="math-inline" data-tex="{html.escape(tex, quote=True)}">'
                    f"{format_math_fallback(tex)}</span>"
                )
                i = end + 1
                continue

        if text[i] == "\\":
            m = re.match(r"^\\(textbf|textit|emph|texttt)\b", text[i:])
            if m:
                cmd = m.group(1)
                arg = read_braced_arg(text, i + len(m.group(0)))
                if arg is not None:
                    val, next_idx = arg
                    inner = html.escape(val, quote=True) if cmd == "texttt" else render_inline(val)
                    tag = "strong" if cmd == "textbf" else "code" if cmd == "texttt" else "em"
                    out.append(f"<{tag}>{inner}</{tag}>")
                    i = next_idx
                    continue

        out.append(html.escape(text[i], quote=True))
        i += 1

    return "".join(out)


def normalize_prose_breaks(raw_chunk: str) -> str:
    out: list[str] = []
    i = 0
    in_math = False
    n = len(raw_chunk)

    while i < n:
        if raw_chunk[i] == "$":
            if not in_math and raw_chunk[i : i + 2] == "$$":
                end = raw_chunk.find("$$", i + 2)
                if end != -1:
                    out.append(raw_chunk[i : end + 2])
                    i = end + 2
                    continue
            in_math = not in_math
            out.append(raw_chunk[i])
            i += 1
            continue

        if not in_math and raw_chunk[i : i + 2] == "\\n":
            next_ch = raw_chunk[i + 2] if i + 2 < n else ""
            if not next_ch.isalpha():
                out.append("\n\n")
                i += 2
                continue

        out.append(raw_chunk[i])
        i += 1

    return "".join(out)


def emit_prose_paragraphs(raw_chunk: str, nodes: list[dict[str, str]]) -> None:
    normalized = normalize_prose_breaks(raw_chunk)
    for part in re.split(r"\n\s*\n+", normalized):
        cleaned = re.sub(r"\s*\n\s*", " ", part).strip()
        if cleaned:
            nodes.append({"type": "paragraph", "text": cleaned})


def parse_article(raw_source: str) -> tuple[str | None, list[dict[str, str]]]:
    src = raw_source.replace("\r\n", "\n").replace("\r", "\n")
    title: str | None = None
    nodes: list[dict[str, str]] = []
    cursor = 0
    prose_start = 0
    n = len(src)

    while cursor < n:
        if src[cursor] == "$":
            if src[cursor : cursor + 2] == "$$":
                end = src.find("$$", cursor + 2)
                if end != -1:
                    cursor = end + 2
                    continue
            else:
                end = cursor + 1
                while end < n:
                    if src[end] == "\\" and end + 1 < n:
                        end += 2
                        continue
                    if src[end] == "$":
                        break
                    end += 1
                if end < n and src[end] == "$":
                    cursor = end + 1
                    continue

        if src[cursor] == "\\":
            m = re.match(r"^\\(title|section|subsection|2048board|2048Board)\b", src[cursor:])
            if m:
                cmd = m.group(1).lower()
                if cmd == "2048board":
                    arg1 = read_braced_arg(src, cursor + len(m.group(0)))
                    arg2 = read_braced_arg(src, arg1[1]) if arg1 else None
                    arg3 = read_braced_arg(src, arg2[1]) if arg2 else None
                    if arg1 and arg2 and arg3:
                        emit_prose_paragraphs(src[prose_start:cursor], nodes)
                        nodes.append(
                            {
                                "type": "board",
                                "tier": arg1[0].strip(),
                                "grid": arg2[0].strip(),
                                "caption": arg3[0].strip(),
                            }
                        )
                        cursor = arg3[1]
                        prose_start = cursor
                        continue
                else:
                    arg = read_braced_arg(src, cursor + len(m.group(0)))
                    if arg:
                        emit_prose_paragraphs(src[prose_start:cursor], nodes)
                        if cmd == "title":
                            title = arg[0].strip()
                        else:
                            nodes.append({"type": cmd, "text": arg[0].strip()})
                        cursor = arg[1]
                        prose_start = cursor
                        continue

        cursor += 1

    if prose_start < n:
        emit_prose_paragraphs(src[prose_start:], nodes)

    return title, nodes


def resolve_tier_meta(tier_raw: str) -> dict[str, object]:
    key = (tier_raw or "standard").strip().lower()
    if key in ("standard", ""):
        return {"card_class": "", "badge_class": "", "badge_label": "", "sparkles": 0, "sparkle_type": ""}
    if key in ("complex", "complex table"):
        return {"card_class": "", "badge_class": "badge-complex", "badge_label": "Complex Table", "sparkles": 0, "sparkle_type": ""}
    if key in ("trivial", "trivial table"):
        return {"card_class": "", "badge_class": "badge-trivial", "badge_label": "Trivial Table", "sparkles": 0, "sparkle_type": ""}
    if key in ("simple", "simple 1", "simple1", "simple type 1", "simple table (type 1)"):
        return {"card_class": "", "badge_class": "badge-simple-1", "badge_label": "Simple Table (Type 1)", "sparkles": 0, "sparkle_type": ""}
    if key in ("golden", "simple 2", "simple2", "simple type 2", "simple table (type 2)"):
        return {"card_class": "tier-golden-simple2", "badge_class": "badge-simple-2", "badge_label": "✦ Simple Table (Type 2) ✦", "sparkles": 3, "sparkle_type": "gold"}
    if key in ("i8", "i8 table"):
        return {"card_class": "tier-golden-i8", "badge_class": "badge-i8", "badge_label": "✦ I8 Table ✦", "sparkles": 5, "sparkle_type": "gold"}
    if key in ("constant trivial", "constant trivial table"):
        return {"card_class": "tier-galactic", "badge_class": "badge-galactic", "badge_label": "✦✦ Constant Trivial Table ✦✦", "sparkles": 5, "sparkle_type": "galactic"}
    if key in ("monomino", "monomino table"):
        return {"card_class": "tier-galactic", "badge_class": "badge-galactic", "badge_label": "✦✦ Monomino Table ✦✦", "sparkles": 5, "sparkle_type": "galactic"}
    if key in ("galactic", "singular", "singular table"):
        return {"card_class": "tier-galactic", "badge_class": "badge-galactic", "badge_label": "✦✦ Singular Table ✦✦", "sparkles": 5, "sparkle_type": "galactic"}
    return {"card_class": "", "badge_class": "badge-trivial", "badge_label": tier_raw, "sparkles": 0, "sparkle_type": ""}


def render_sparkles(count: int, sparkle_type: str) -> str:
    if not count:
        return ""
    positions = [
        {"top": "8px", "left": "10px", "delay": "0s", "lg": False},
        {"top": "10px", "right": "12px", "delay": "0.9s", "lg": True},
        {"bottom": "12px", "left": "14px", "delay": "1.6s", "lg": False},
        {"bottom": "10px", "right": "12px", "delay": "0.45s", "lg": True},
        {"top": "48%", "right": "8px", "delay": "1.25s", "lg": False},
    ]
    out: list[str] = []
    for i in range(min(count, len(positions))):
        p = positions[i]
        if sparkle_type == "galactic":
            color_cls = "sparkle-crimson" if i % 2 == 0 else "sparkle-violet"
        else:
            color_cls = "sparkle-gold"
        size_cls = " sparkle-lg" if p["lg"] else ""
        style_parts = [f"animation-delay:{p['delay']}"]
        for edge in ("top", "bottom", "left", "right"):
            if edge in p:
                style_parts.append(f"{edge}:{p[edge]}")
        out.append(f'<span class="sparkle {color_cls}{size_cls}" style="{";".join(style_parts)}" aria-hidden="true"></span>')
    return "".join(out)


def render_board_html(node: dict[str, str]) -> str:
    rows = [[c.strip() for c in r.split(",")] for r in node["grid"].split("/") if r.strip()]
    cols = max((len(r) for r in rows), default=1)
    meta = resolve_tier_meta(node["tier"])

    cells: list[str] = []
    for row in rows:
        for c in range(cols):
            raw = row[c] if c < len(row) else "."
            if raw in (".", ""):
                cells.append('<div class="tile tile-nonshape" aria-hidden="true"></div>')
            elif raw in ("0", "_"):
                cells.append('<div class="tile tile-empty" aria-label="empty cell"></div>')
            else:
                try:
                    num = int(raw)
                    color_key: str | int = 2048 if num >= 2048 else num
                except ValueError:
                    color_key = "empty"
                len_cls = " tile-digits-4" if len(raw) >= 4 else " tile-digits-3" if len(raw) == 3 else ""
                cells.append(f'<div class="tile tile-{color_key}{len_cls}">{html.escape(raw, quote=True)}</div>')

    card_classes = " ".join(c for c in ("board-card", str(meta["card_class"])) if c)
    badge_html = (
        f'<span class="board-card-tier {meta["badge_class"]}">{html.escape(str(meta["badge_label"]), quote=True)}</span>'
        if meta["badge_label"]
        else ""
    )
    sparkles_html = render_sparkles(int(meta["sparkles"]), str(meta["sparkle_type"]))
    caption_html = f'<p class="board-caption">{render_inline(node["caption"])}</p>' if node["caption"] else ""

    return (
        f'<figure class="{card_classes}">'
        f"{sparkles_html}{badge_html}"
        f'<div class="poly-grid" style="grid-template-columns: repeat({cols}, auto);">{"".join(cells)}</div>'
        f"{caption_html}"
        f"</figure>"
    )


def render_compiled_body(nodes: list[dict[str, str]]) -> str:
    out: list[str] = []
    i = 0
    while i < len(nodes):
        node = nodes[i]
        if node["type"] == "board":
            boards: list[str] = []
            while i < len(nodes) and nodes[i]["type"] == "board":
                boards.append(render_board_html(nodes[i]))
                i += 1
            out.append(f'        <div class="board-row">{"".join(boards)}</div>')
            continue
        if node["type"] == "section":
            out.append(f'        <h2 class="article-section">{render_inline(node["text"])}</h2>')
        elif node["type"] == "subsection":
            out.append(f'        <h3 class="article-subsection">{render_inline(node["text"])}</h3>')
        elif node["type"] == "paragraph":
            out.append(f'        <p class="article-paragraph">{render_inline(node["text"])}</p>')
        i += 1
    return "\n".join(out)


def compile_all() -> None:
    for txt_path in sorted(ARTICLES_DIR.glob("*.txt")):
        raw = txt_path.read_text(encoding="utf-8")
        title, nodes = parse_article(raw)
        fallback_title = txt_path.stem.replace("-", " ").title()
        article_title = title or fallback_title
        body_html = render_compiled_body(nodes)
        html_out = HTML_TEMPLATE.format(
            page_title=html.escape(f"{article_title} | VaalbaraSpace", quote=True),
            article_title=html.escape(article_title, quote=True),
            article_body=body_html,
            txt_filename=txt_path.name,
        )
        out_path = txt_path.with_suffix(".html")
        out_path.write_text(html_out, encoding="utf-8")
        print(f"Compiled {txt_path.name} -> {out_path.name}")


if __name__ == "__main__":
    compile_all()

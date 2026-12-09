(function (global) {
  "use strict";

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function skipWhitespace(src, idx) {
    while (idx < src.length && /\s/.test(src[idx])) {
      idx++;
    }
    return idx;
  }

  function readBracedArg(src, startIdx) {
    let i = skipWhitespace(src, startIdx);
    if (i >= src.length || src[i] !== "{") {
      return null;
    }
    i++; // consume opening '{'
    let depth = 1;
    let out = "";
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (ch === "\\" && i + 1 < src.length && (src[i + 1] === "{" || src[i + 1] === "}")) {
        out += ch + src[i + 1];
        i += 2;
        continue;
      }
      if (ch === "{") {
        depth++;
        out += ch;
      } else if (ch === "}") {
        depth--;
        if (depth > 0) {
          out += ch;
        }
      } else {
        out += ch;
      }
      i++;
    }
    return { value: out, nextIndex: i };
  }

  const BARE_MATH_SYMBOLS = {
    leq: "≤",
    geq: "≥",
    neq: "≠",
    infty: "∞",
    to: "→",
    rightarrow: "→",
    cdot: "·",
    times: "×",
    pm: "±",
    approx: "≈",
    equiv: "≡",
  };

  function formatMathFallback(tex) {
    let out = "";
    let i = 0;
    const src = tex.trim();

    while (i < src.length) {
      if (src[i] === "\\") {
        const rest = src.slice(i);
        const fracMatch = rest.match(/^\\frac(?![a-zA-Z])/);
        if (fracMatch) {
          const num = readBracedArg(src, i + fracMatch[0].length);
          const den = num ? readBracedArg(src, num.nextIndex) : null;
          if (num && den) {
            out +=
              '<span class="frac-fallback"><span class="frac-num">' +
              formatMathFallback(num.value) +
              '</span><span class="frac-den">' +
              formatMathFallback(den.value) +
              "</span></span>";
            i = den.nextIndex;
            continue;
          }
        }

        const symMatch = rest.match(/^\\([a-zA-Z]+)/);
        if (symMatch) {
          const name = symMatch[1];
          if (BARE_MATH_SYMBOLS[name]) {
            out += BARE_MATH_SYMBOLS[name];
            i += symMatch[0].length;
            continue;
          }
          if (name === "lim") {
            out += "lim";
            i += symMatch[0].length;
            continue;
          }
        }
      }

      if (src[i] === "^" || src[i] === "_") {
        const tag = src[i] === "^" ? "sup" : "sub";
        const braced = readBracedArg(src, i + 1);
        if (braced) {
          out += "<" + tag + ">" + formatMathFallback(braced.value) + "</" + tag + ">";
          i = braced.nextIndex;
          continue;
        }
        if (i + 1 < src.length && /[A-Za-z0-9]/.test(src[i + 1])) {
          out += "<" + tag + ">" + escapeHtml(src[i + 1]) + "</" + tag + ">";
          i += 2;
          continue;
        }
      }

      out += escapeHtml(src[i]);
      i++;
    }

    return out;
  }

  function renderInline(text) {
    let html = "";
    let i = 0;

    while (i < text.length) {
      // Display math $$...$$
      if (text[i] === "$" && text[i + 1] === "$") {
        const end = text.indexOf("$$", i + 2);
        if (end !== -1) {
          const tex = text.slice(i + 2, end).trim();
          html +=
            '<span class="math-display" data-tex="' +
            escapeHtml(tex) +
            '">' +
            formatMathFallback(tex) +
            "</span>";
          i = end + 2;
          continue;
        }
      }

      // Inline math $...$
      if (text[i] === "$") {
        let end = i + 1;
        while (end < text.length) {
          if (text[end] === "\\" && end + 1 < text.length) {
            end += 2;
            continue;
          }
          if (text[end] === "$") {
            break;
          }
          end++;
        }
        if (end < text.length && text[end] === "$") {
          const tex = text.slice(i + 1, end).trim();
          html +=
            '<span class="math-inline" data-tex="' +
            escapeHtml(tex) +
            '">' +
            formatMathFallback(tex) +
            "</span>";
          i = end + 1;
          continue;
        }
      }

      // Inline commands outside $...$
      if (text[i] === "\\") {
        const rest = text.slice(i);
        const cmdMatch = rest.match(/^\\(textbf|textit|emph|texttt|set)\b/);
        if (cmdMatch) {
          const cmd = cmdMatch[1];
          const arg = readBracedArg(text, i + cmdMatch[0].length);
          if (arg) {
            if (cmd === "set") {
              let trimmed = arg.value.trim();
              if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
                trimmed = trimmed.slice(1, -1).trim();
              }
              html += '<span class="set-chip">{' + renderInline(trimmed) + "}</span>";
            } else {
              const inner = cmd === "texttt" ? escapeHtml(arg.value) : renderInline(arg.value);
              if (cmd === "textbf") {
                html += "<strong>" + inner + "</strong>";
              } else if (cmd === "texttt") {
                html += "<code>" + inner + "</code>";
              } else {
                html += "<em>" + inner + "</em>";
              }
            }
            i = arg.nextIndex;
            continue;
          }
        }

        const fracMatch = rest.match(/^\\frac(?![a-zA-Z])/);
        if (fracMatch) {
          const num = readBracedArg(text, i + fracMatch[0].length);
          const den = num ? readBracedArg(text, num.nextIndex) : null;
          if (num && den) {
            const tex = "\\frac{" + num.value + "}{" + den.value + "}";
            html +=
              '<span class="math-inline" data-tex="' +
              escapeHtml(tex) +
              '">' +
              formatMathFallback(tex) +
              "</span>";
            i = den.nextIndex;
            continue;
          }
        }

        const symMatch = rest.match(/^\\([a-zA-Z]+)/);
        if (symMatch && BARE_MATH_SYMBOLS[symMatch[1]]) {
          const cmd = "\\" + symMatch[1];
          html +=
            '<span class="math-inline" data-tex="' +
            cmd +
            '">' +
            BARE_MATH_SYMBOLS[symMatch[1]] +
            "</span>";
          i += symMatch[0].length;
          continue;
        }
      }

      html += escapeHtml(text[i]);
      i++;
    }

    return html;
  }

  function normalizeProseBreaks(rawChunk) {
    // Convert literal \n (not preceded by \ and not starting commands like \neq) outside math
    let out = "";
    let i = 0;
    let inMath = false;

    while (i < rawChunk.length) {
      if (rawChunk[i] === "$") {
        if (!inMath && rawChunk[i + 1] === "$") {
          const end = rawChunk.indexOf("$$", i + 2);
          if (end !== -1) {
            out += rawChunk.slice(i, end + 2);
            i = end + 2;
            continue;
          }
        }
        inMath = !inMath;
        out += rawChunk[i];
        i++;
        continue;
      }

      if (!inMath && rawChunk[i] === "\\" && rawChunk[i + 1] === "n") {
        const nextChar = rawChunk[i + 2] || "";
        if (!/[a-zA-Z]/.test(nextChar)) {
          out += "\n\n";
          i += 2;
          continue;
        }
      }

      out += rawChunk[i];
      i++;
    }

    return out;
  }

  function emitProseParagraphs(rawChunk, nodes) {
    const normalized = normalizeProseBreaks(rawChunk);
    const parts = normalized.split(/\n\s*\n+/);
    for (const part of parts) {
      const cleaned = part.replace(/\s*\n\s*/g, " ").trim();
      if (cleaned.length > 0) {
        nodes.push({ type: "paragraph", text: cleaned });
      }
    }
  }

  function parseArticle(rawSource) {
    const src = rawSource.replace(/\r\n?/g, "\n");
    let title = null;
    const nodes = [];
    let cursor = 0;
    let proseStart = 0;

    while (cursor < src.length) {
      // Skip math regions so commands inside math aren't treated as block tags
      if (src[cursor] === "$") {
        if (src[cursor + 1] === "$") {
          const end = src.indexOf("$$", cursor + 2);
          if (end !== -1) {
            cursor = end + 2;
            continue;
          }
        } else {
          let end = cursor + 1;
          while (end < src.length) {
            if (src[end] === "\\" && end + 1 < src.length) {
              end += 2;
              continue;
            }
            if (src[end] === "$") break;
            end++;
          }
          if (end < src.length && src[end] === "$") {
            cursor = end + 1;
            continue;
          }
        }
      }

      if (src[cursor] === "\\") {
        const rest = src.slice(cursor);
        const blockMatch = rest.match(/^\\(title|section|subsection|conjecture|Conjecture|2048board|2048Board)\b/);
        if (blockMatch) {
          const cmd = blockMatch[1].toLowerCase();
          if (cmd === "2048board") {
            const arg1 = readBracedArg(src, cursor + blockMatch[0].length);
            const arg2 = arg1 ? readBracedArg(src, arg1.nextIndex) : null;
            const arg3 = arg2 ? readBracedArg(src, arg2.nextIndex) : null;
            if (arg1 && arg2 && arg3) {
              emitProseParagraphs(src.slice(proseStart, cursor), nodes);
              nodes.push({
                type: "board",
                tier: arg1.value.trim(),
                grid: arg2.value.trim(),
                caption: arg3.value.trim(),
              });
              cursor = arg3.nextIndex;
              proseStart = cursor;
              continue;
            }
          } else if (cmd === "conjecture") {
            const arg1 = readBracedArg(src, cursor + blockMatch[0].length);
            if (arg1) {
              const arg2 = readBracedArg(src, arg1.nextIndex);
              emitProseParagraphs(src.slice(proseStart, cursor), nodes);
              if (arg2) {
                nodes.push({
                  type: "conjecture",
                  title: arg1.value.trim(),
                  body: arg2.value.trim(),
                });
                cursor = arg2.nextIndex;
              } else {
                nodes.push({
                  type: "conjecture",
                  title: "Conjecture",
                  body: arg1.value.trim(),
                });
                cursor = arg1.nextIndex;
              }
              proseStart = cursor;
              continue;
            }
          } else {
            const arg = readBracedArg(src, cursor + blockMatch[0].length);
            if (arg) {
              emitProseParagraphs(src.slice(proseStart, cursor), nodes);
              if (cmd === "title") {
                title = arg.value.trim();
              } else {
                nodes.push({ type: cmd, text: arg.value.trim() });
              }
              cursor = arg.nextIndex;
              proseStart = cursor;
              continue;
            }
          }
        }
      }

      cursor++;
    }

    if (proseStart < src.length) {
      emitProseParagraphs(src.slice(proseStart), nodes);
    }

    return { title, nodes };
  }

  function resolveTierMeta(tierRaw) {
    const key = (tierRaw || "standard").trim().toLowerCase();
    if (key === "standard" || key === "") {
      return { cardClass: "", badgeClass: "", badgeLabel: "", sparkles: 0, sparkleType: "" };
    }
    if (key === "complex" || key === "complex table") {
      return { cardClass: "", badgeClass: "badge-complex", badgeLabel: "Complex Table", sparkles: 0, sparkleType: "" };
    }
    if (key === "trivial" || key === "trivial table") {
      return { cardClass: "", badgeClass: "badge-trivial", badgeLabel: "Trivial Table", sparkles: 0, sparkleType: "" };
    }
    if (key === "simple" || key === "simple 1" || key === "simple1" || key === "simple type 1" || key === "simple table (type 1)") {
      return { cardClass: "", badgeClass: "badge-simple-1", badgeLabel: "Simple Table (Type 1)", sparkles: 0, sparkleType: "" };
    }
    if (key === "golden" || key === "simple 2" || key === "simple2" || key === "simple type 2" || key === "simple table (type 2)") {
      return { cardClass: "tier-golden-simple2", badgeClass: "badge-simple-2", badgeLabel: "✦ Simple Table (Type 2) ✦", sparkles: 3, sparkleType: "gold" };
    }
    if (key === "i8" || key === "i8 table") {
      return { cardClass: "tier-golden-i8", badgeClass: "badge-i8", badgeLabel: "✦ I8 Table ✦", sparkles: 5, sparkleType: "gold" };
    }
    if (key === "constant trivial" || key === "constant trivial table") {
      return { cardClass: "tier-galactic", badgeClass: "badge-galactic", badgeLabel: "✦✦ Constant Trivial Table ✦✦", sparkles: 5, sparkleType: "galactic" };
    }
    if (key === "monomino" || key === "monomino table") {
      return { cardClass: "tier-galactic", badgeClass: "badge-galactic", badgeLabel: "✦✦ Monomino Table ✦✦", sparkles: 5, sparkleType: "galactic" };
    }
    if (key === "galactic" || key === "singular" || key === "singular table") {
      return { cardClass: "tier-galactic", badgeClass: "badge-galactic", badgeLabel: "✦✦ Singular Table ✦✦", sparkles: 5, sparkleType: "galactic" };
    }
    return { cardClass: "", badgeClass: "badge-trivial", badgeLabel: tierRaw, sparkles: 0, sparkleType: "" };
  }

  function renderSparkles(count, type) {
    if (!count) return "";
    const positions = [
      { top: "8px", left: "10px", delay: "0s", lg: false },
      { top: "10px", right: "12px", delay: "0.9s", lg: true },
      { bottom: "12px", left: "14px", delay: "1.6s", lg: false },
      { bottom: "10px", right: "12px", delay: "0.45s", lg: true },
      { top: "48%", right: "8px", delay: "1.25s", lg: false },
    ];
    let html = "";
    for (let i = 0; i < Math.min(count, positions.length); i++) {
      const p = positions[i];
      const colorClass =
        type === "galactic"
          ? i % 2 === 0
            ? "sparkle-crimson"
            : "sparkle-violet"
          : "sparkle-gold";
      const sizeClass = p.lg ? " sparkle-lg" : "";
      const styleParts = ["animation-delay:" + p.delay];
      if (p.top) styleParts.push("top:" + p.top);
      if (p.bottom) styleParts.push("bottom:" + p.bottom);
      if (p.left) styleParts.push("left:" + p.left);
      if (p.right) styleParts.push("right:" + p.right);
      html += '<span class="sparkle ' + colorClass + sizeClass + '" style="' + styleParts.join(";") + '" aria-hidden="true"></span>';
    }
    return html;
  }

  function renderBoardHtml(node) {
    const rows = node.grid
      .split("/")
      .map((r) => r.split(",").map((c) => c.trim()))
      .filter((r) => r.length > 0);
    const cols = rows.reduce((max, r) => Math.max(max, r.length), 1);
    const meta = resolveTierMeta(node.tier);

    let cellsHtml = "";
    for (const row of rows) {
      for (let c = 0; c < cols; c++) {
        const raw = c < row.length ? row[c] : ".";
        if (raw === "." || raw === "") {
          cellsHtml += '<div class="tile tile-nonshape" aria-hidden="true"></div>';
        } else if (raw === "0" || raw === "_") {
          cellsHtml += '<div class="tile tile-empty" aria-label="empty cell"></div>';
        } else {
          const num = parseInt(raw, 10);
          const colorKey = !Number.isNaN(num) ? (num >= 2048 ? 2048 : num) : "empty";
          const lenClass = raw.length >= 4 ? " tile-digits-4" : raw.length === 3 ? " tile-digits-3" : "";
          cellsHtml += '<div class="tile tile-' + colorKey + lenClass + '">' + escapeHtml(raw) + "</div>";
        }
      }
    }

    const cardClasses = ["board-card", meta.cardClass].filter(Boolean).join(" ");
    const badgeHtml = meta.badgeLabel
      ? '<span class="board-card-tier ' + meta.badgeClass + '">' + escapeHtml(meta.badgeLabel) + "</span>"
      : "";
    const sparklesHtml = renderSparkles(meta.sparkles, meta.sparkleType);
    const captionHtml = node.caption
      ? '<p class="board-caption">' + renderInline(node.caption) + "</p>"
      : "";

    const infoHtml =
      badgeHtml || captionHtml
        ? '<div class="board-info">' + badgeHtml + captionHtml + "</div>"
        : "";

    return (
      '<figure class="' +
      cardClasses +
      '">' +
      sparklesHtml +
      '<div class="poly-grid" style="grid-template-columns: repeat(' +
      cols +
      ', auto);">' +
      cellsHtml +
      "</div>" +
      infoHtml +
      "</figure>"
    );
  }

  function renderConjectureHtml(node) {
    const bodyNodes = [];
    emitProseParagraphs(node.body, bodyNodes);
    const bodyHtml = bodyNodes.length
      ? bodyNodes.map((n) => "<p>" + renderInline(n.text) + "</p>").join("")
      : "<p>" + renderInline(node.body) + "</p>";

    return (
      '<aside class="conjecture-box">' +
      '<div class="conjecture-header">' +
      renderInline(node.title || "Conjecture") +
      "</div>" +
      '<div class="conjecture-body">' +
      bodyHtml +
      "</div>" +
      "</aside>"
    );
  }

  function renderCompiledBody(nodes) {
    let html = "";
    for (const node of nodes) {
      if (node.type === "board") {
        html += '<div class="board-row">' + renderBoardHtml(node) + "</div>";
      } else if (node.type === "conjecture") {
        html += renderConjectureHtml(node);
      } else if (node.type === "section") {
        html += '<h2 class="article-section">' + renderInline(node.text) + "</h2>";
      } else if (node.type === "subsection") {
        html += '<h3 class="article-subsection">' + renderInline(node.text) + "</h3>";
      } else if (node.type === "paragraph") {
        html += '<p class="article-paragraph">' + renderInline(node.text) + "</p>";
      }
    }
    return html;
  }

  function renderMathElements(container) {
    if (!global.katex) return;
    const nodes = container.querySelectorAll(".math-inline[data-tex], .math-display[data-tex]");
    for (const el of nodes) {
      const tex = el.getAttribute("data-tex");
      const displayMode = el.classList.contains("math-display");
      try {
        global.katex.render(tex, el, { displayMode, throwOnError: false });
      } catch (_err) {
        // Leave fallback HTML intact
      }
    }
  }

  async function hydrateArticle(options) {
    const titleEl = document.getElementById(options.titleId || "article-title");
    const bodyEl = document.getElementById(options.bodyId || "article-content");
    const sourceUrl = options.sourceUrl;

    // Always render KaTeX for any pre-compiled math on initial load (works on file:// too)
    if (bodyEl) {
      renderMathElements(bodyEl);
    }

    // Over HTTP/HTTPS, fetch live .txt source and compile dynamically
    if (sourceUrl && (window.location.protocol === "http:" || window.location.protocol === "https:")) {
      try {
        const res = await fetch(sourceUrl, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const text = await res.text();
        const compiled = parseArticle(text);
        if (compiled.title && titleEl) {
          titleEl.textContent = compiled.title;
          document.title = compiled.title + " | Vaalbara Space";
        }
        if (bodyEl) {
          bodyEl.innerHTML = renderCompiledBody(compiled.nodes);
          renderMathElements(bodyEl);
        }
      } catch (err) {
        if (bodyEl && !bodyEl.innerHTML.trim()) {
          bodyEl.innerHTML = '<p class="article-placeholder">Failed to load article source.</p>';
        }
      }
    }
  }

  global.ArticleCompiler = {
    parseArticle,
    renderCompiledBody,
    renderMathElements,
    hydrateArticle,
  };
})(window);

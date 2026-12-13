import MarkdownIt, { type PluginSimple } from 'markdown-it';
import abbrPlugin from 'markdown-it-abbr';
import attrsPlugin from 'markdown-it-attrs';
import deflistPlugin from 'markdown-it-deflist';
import { full as emojiPlugin } from 'markdown-it-emoji';
import footnotePlugin from 'markdown-it-footnote';
import insPlugin from 'markdown-it-ins';
import markPlugin from 'markdown-it-mark';
import subPlugin from 'markdown-it-sub';
import supPlugin from 'markdown-it-sup';
import taskListsPlugin from 'markdown-it-task-lists';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import katex from 'katex';
import type { AppSettings, CompiledResult, TocItem } from './types';

const CJK_CHAR_RE =
  /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]/;

function slugifyHeading(text: string): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return base || 'section';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function applyCjkPlugin(md: MarkdownIt): void {
  md.renderer.rules.softbreak = (tokens, idx, options) => {
    if (options.breaks) return '<br>\n';
    const prev = tokens[idx - 1];
    const next = tokens[idx + 1];
    const prevChar = prev?.content?.slice(-1) ?? '';
    const nextChar = next?.content?.slice(0, 1) ?? '';
    if (CJK_CHAR_RE.test(prevChar) && CJK_CHAR_RE.test(nextChar)) {
      return '';
    }
    return '\n';
  };
}

function applyMathTokens(source: string): {
  processed: string;
  restore: (html: string) => string;
} {
  const blocks: Array<{ token: string; latex: string; display: boolean }> = [];
  let counter = 0;

  // Protect fenced code blocks and inline code spans first
  const codePlaceholders: Array<{ token: string; raw: string }> = [];
  let text = source.replace(/(^|\n)(```+|~~~+)[\s\S]*?\n\2[ \t]*(?=\n|$)/g, (match) => {
    const token = `@@CODE_BLOCK_${counter++}@@`;
    codePlaceholders.push({ token, raw: match });
    return token;
  });

  text = text.replace(/`[^`\n]+`/g, (match) => {
    const token = `@@CODE_INLINE_${counter++}@@`;
    codePlaceholders.push({ token, raw: match });
    return token;
  });

  // Block math $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_match, latex: string) => {
    const token = `CHROMEX_MATH_BLOCK_${counter++}_END`;
    blocks.push({ token, latex: latex.trim(), display: true });
    return `\n\n${token}\n\n`;
  });

  // Inline math $...$ (avoid matching escaped \$ or currency like $100)
  text = text.replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (_match, prefix: string, latex: string) => {
    const token = `CHROMEX_MATH_INLINE_${counter++}_END`;
    blocks.push({ token, latex: latex.trim(), display: false });
    return `${prefix}${token}`;
  });

  // Restore code placeholders before markdown-it parses them
  for (const item of codePlaceholders) {
    text = text.replace(item.token, () => item.raw);
  }

  const restore = (html: string): string => {
    let out = html;
    for (const item of blocks) {
      let rendered: string;
      try {
        rendered = katex.renderToString(item.latex, {
          displayMode: item.display,
          throwOnError: false,
          strict: false,
        });
      } catch {
        rendered = `<code>${escapeHtml(item.latex)}</code>`;
      }
      const wrapped = item.display
        ? `<div class="chromex-math-block">${rendered}</div>`
        : `<span class="chromex-math-inline">${rendered}</span>`;
      out = out.replace(new RegExp(`<p>\\s*${item.token}\\s*</p>`, 'g'), wrapped);
      out = out.replace(item.token, () => wrapped);
    }
    return out;
  };

  return { processed: text, restore };
}

export function compileMarkdown(
  source: string,
  settings: Pick<AppSettings, 'compiler' | 'content'>
): CompiledResult {
  const { compiler, content } = settings;
  const opts = compiler.options;
  const toc: TocItem[] = [];
  const usedSlugs = new Map<string, number>();
  let hasMermaid = false;

  const md = new MarkdownIt({
    html: opts.html,
    breaks: opts.breaks,
    linkify: opts.linkify,
    typographer: opts.typographer,
    highlight(str: string, lang: string): string {
      const normalizedLang = lang.trim().toLowerCase();
      if (normalizedLang === 'mermaid' && content.mermaid) {
        hasMermaid = true;
        return `<div class="mermaid-block" data-mermaid="${escapeHtml(str)}"><pre class="mermaid-source"><code>${escapeHtml(str)}</code></pre></div>`;
      }

      if (content.syntax) {
        try {
          if (normalizedLang && hljs.getLanguage(normalizedLang)) {
            const highlighted = hljs.highlight(str, {
              language: normalizedLang,
              ignoreIllegals: true,
            }).value;
            return `<pre class="hljs chromex-code-block" data-lang="${escapeHtml(normalizedLang)}"><code class="language-${escapeHtml(normalizedLang)}">${highlighted}</code></pre>`;
          }
          const auto = hljs.highlightAuto(str).value;
          return `<pre class="hljs chromex-code-block" data-lang="${escapeHtml(normalizedLang || 'text')}"><code>${auto}</code></pre>`;
        } catch {
          // fallback to plain escaped code
        }
      }

      return `<pre class="chromex-code-block" data-lang="${escapeHtml(normalizedLang || 'text')}"><code>${escapeHtml(str)}</code></pre>`;
    },
  });

  // Override default fence rule when highlight returns a complete <pre> or <div class="mermaid-block">
  const defaultFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const info = token.info ? token.info.trim().split(/\s+/g)[0] : '';
    if (info.toLowerCase() === 'mermaid' && content.mermaid) {
      hasMermaid = true;
      return `<div class="mermaid-block" data-mermaid="${escapeHtml(token.content)}"><pre class="mermaid-source"><code>${escapeHtml(token.content)}</code></pre></div>\n`;
    }
    if (defaultFence) {
      return defaultFence(tokens, idx, options, env, self);
    }
    return self.renderToken(tokens, idx, options);
  };

  if (opts.abbr) md.use(abbrPlugin);
  if (opts.attrs) md.use(attrsPlugin as unknown as PluginSimple);
  if (opts.cjk) applyCjkPlugin(md);
  if (opts.deflist) md.use(deflistPlugin);
  if (opts.footnote) md.use(footnotePlugin);
  if (opts.ins) md.use(insPlugin);
  if (opts.mark) md.use(markPlugin);
  if (opts.sub) md.use(subPlugin);
  if (opts.sup) md.use(supPlugin);
  if (opts.tasklists) md.use(taskListsPlugin, { enabled: false, label: true });
  if (content.emoji) md.use(emojiPlugin);

  // Heading IDs & TOC extraction
  md.core.ruler.push('chromex_toc', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type !== 'heading_open') continue;
      const level = Number(token.tag.slice(1));
      const inlineToken = tokens[i + 1];
      const text = inlineToken?.type === 'inline'
        ? (inlineToken.children ?? [])
            .filter((c) => c.type === 'text' || c.type === 'code_inline')
            .map((c) => c.content)
            .join('') || inlineToken.content
        : '';

      const existingId = token.attrGet('id');
      let slug = existingId || slugifyHeading(text);
      const count = usedSlugs.get(slug) ?? 0;
      usedSlugs.set(slug, count + 1);
      if (count > 0 && !existingId) {
        slug = `${slug}-${count}`;
      }
      token.attrSet('id', slug);
      toc.push({ id: slug, level, text: text.trim() || slug });
    }
  });

  let input = source;
  let restoreMath: ((html: string) => string) | null = null;
  if (content.mathjax) {
    const mathState = applyMathTokens(source);
    input = mathState.processed;
    restoreMath = mathState.restore;
  }

  let rawHtml = md.render(input);
  if (restoreMath) {
    rawHtml = restoreMath(rawHtml);
  }

  const sanitized = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    ADD_TAGS: ['input', 'ins', 'mark', 'abbr', 'dl', 'dt', 'dd', 'semantics', 'annotation'],
    ADD_ATTR: [
      'id',
      'class',
      'type',
      'checked',
      'disabled',
      'data-mermaid',
      'data-lang',
      'aria-hidden',
      'target',
      'rel',
      'xmlns',
      'encoding',
      'mathvariant',
      'stretchy',
      'fence',
      'separator',
      'lspace',
      'rspace',
    ],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  });

  return {
    html: sanitized,
    toc: content.toc ? toc : [],
    hasMermaid,
  };
}

let mermaidIdCounter = 0;

export async function renderMermaidBlocks(
  container: HTMLElement,
  isDark: boolean
): Promise<void> {
  const blocks = Array.from(container.querySelectorAll<HTMLElement>('.mermaid-block'));
  if (blocks.length === 0) return;

  const mermaidMod = await import('mermaid');
  const mermaid = mermaidMod.default;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: isDark ? 'dark' : 'default',
  });

  for (const block of blocks) {
    const code = block.getAttribute('data-mermaid');
    if (!code) continue;
    const renderId = `chromex-mermaid-${++mermaidIdCounter}`;
    try {
      const { svg } = await mermaid.render(renderId, code);
      const safeSvg = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, html: true },
        ADD_TAGS: ['foreignObject'],
        FORBID_TAGS: ['script'],
      });
      block.innerHTML = safeSvg;
      block.classList.add('mermaid-rendered');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid Mermaid diagram';
      block.innerHTML = `<div class="mermaid-error">Mermaid error: ${escapeHtml(message)}</div><pre><code>${escapeHtml(code)}</code></pre>`;
    }
  }
}

export function attachCodeCopyButtons(container: HTMLElement): void {
  const blocks = container.querySelectorAll<HTMLPreElement>('pre.chromex-code-block');
  for (const pre of blocks) {
    if (pre.parentElement?.classList.contains('chromex-code-wrapper')) continue;
    const wrapper = document.createElement('div');
    wrapper.className = 'chromex-code-wrapper';
    pre.parentNode?.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chromex-code-copy';
    btn.textContent = 'Copy';
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code')?.textContent ?? '';
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1500);
      } catch {
        btn.textContent = 'Failed';
      }
    });
    wrapper.appendChild(btn);
  }
}

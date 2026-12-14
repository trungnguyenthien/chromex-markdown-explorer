import { describe, expect, it } from 'vitest';
import themesCss from '../src/shared/themes/markdown-themes.css?raw';
import {
  createOriginRule,
  DEFAULT_SETTINGS,
  isDarkContentTheme,
  isMarkdownPath,
  matchOriginRule,
  normalizeOriginPattern,
  shouldRenderDocument,
} from '../src/shared/settings';

describe('settings helpers', () => {
  it('normalizes pasted URLs and wildcard patterns into valid MV3 origin patterns', () => {
    expect(normalizeOriginPattern('https://raw.githubusercontent.com/user/repo/README.md')).toBe(
      'https://raw.githubusercontent.com/*'
    );
    expect(normalizeOriginPattern('http://localhost:3000/docs')).toBe('http://localhost:3000/*');
    expect(normalizeOriginPattern('*://*')).toBe('*://*/*');
    expect(normalizeOriginPattern('docs.example.com')).toBe('https://docs.example.com/*');
    expect(normalizeOriginPattern('')).toBeNull();
  });

  it('matches markdown extensions including hashes and query strings', () => {
    expect(isMarkdownPath('README.md')).toBe(true);
    expect(isMarkdownPath('guide.markdown#section')).toBe(true);
    expect(isMarkdownPath('notes.mdtxt?raw=1')).toBe(true);
    expect(isMarkdownPath('image.png')).toBe(false);
    expect(isMarkdownPath('app.ts')).toBe(false);
  });

  it('matches file:// and specific site origins', () => {
    const origins = {
      ...DEFAULT_SETTINGS.origins,
      '*://*/*': createOriginRule(),
      'https://raw.githubusercontent.com/*': createOriginRule(),
    };

    expect(matchOriginRule('file:///Users/demo/README.md', origins)?.pattern).toBe('file://');
    expect(
      matchOriginRule('https://raw.githubusercontent.com/a/b/README.md', origins)?.pattern
    ).toBe('https://raw.githubusercontent.com/*');
    expect(matchOriginRule('https://example.com/file.md', origins)?.pattern).toBe('*://*/*');
  });

  it('only renders raw text documents and never clobbers regular HTML pages', () => {
    const rule = createOriginRule();
    expect(
      shouldRenderDocument({
        url: 'https://example.com/page.html',
        contentType: 'text/html',
        isRawTextDocument: false,
        rule,
      })
    ).toBe(false);

    expect(
      shouldRenderDocument({
        url: 'file:///Users/demo/notes.md',
        contentType: 'text/plain',
        isRawTextDocument: true,
        rule,
      })
    ).toBe(true);

    expect(
      shouldRenderDocument({
        url: 'file:///Users/demo/script.js',
        contentType: 'text/plain',
        isRawTextDocument: true,
        rule,
      })
    ).toBe(false);
  });

  it('maps light and dark syntax palettes consistently to every ContentTheme', () => {
    const lightThemes = ['GITHUB', 'SOLARIZED-LIGHT', 'VSCODE-LIGHT', 'MINIMAL'] as const;
    const darkThemes = ['GITHUB-DARK', 'SOLARIZED-DARK', 'VSCODE-DARK'] as const;

    for (const theme of lightThemes) {
      expect(isDarkContentTheme(theme)).toBe(false);
    }
    for (const theme of darkThemes) {
      expect(isDarkContentTheme(theme)).toBe(true);
    }

    for (const theme of [...lightThemes, ...darkThemes]) {
      const selector = `.chromex-md-body[data-md-theme="${theme}"]`;
      const idx = themesCss.indexOf(selector);
      expect(idx).toBeGreaterThan(-1);
      const block = themesCss.slice(idx, themesCss.indexOf('}', idx));
      expect(block).toContain('--hljs-bg:');
      expect(block).toContain('--hljs-fg:');
      expect(block).toContain(isDarkContentTheme(theme) ? 'color-scheme: dark;' : 'color-scheme: light;');
    }
  });
});

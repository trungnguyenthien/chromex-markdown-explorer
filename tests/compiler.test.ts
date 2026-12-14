import { describe, expect, it } from 'vitest';
import { compileMarkdown, encodePlantUml } from '../src/shared/compiler';
import { cloneDefaults } from '../src/shared/settings';

describe('compileMarkdown', () => {
  it('renders headings, TOC, and syntax-highlighted code blocks', () => {
    const settings = cloneDefaults();
    const md = [
      '# Main Title',
      '',
      '## Sub Section',
      '',
      '```ts',
      'const x: number = 42;',
      '```',
    ].join('\n');

    const result = compileMarkdown(md, settings);
    expect(result.html).toContain('<h1 id="main-title">Main Title</h1>');
    expect(result.html).toContain('<h2 id="sub-section">Sub Section</h2>');
    expect(result.html).toContain('chromex-code-block');
    expect(result.toc).toEqual([
      { id: 'main-title', level: 1, text: 'Main Title' },
      { id: 'sub-section', level: 2, text: 'Sub Section' },
    ]);
  });

  it('supports markdown-it plugin toggles (tasklists, footnote, mark, ins, abbr)', () => {
    const settings = cloneDefaults();
    settings.compiler.options.footnote = true;
    settings.compiler.options.mark = true;
    settings.compiler.options.ins = true;
    settings.compiler.options.abbr = true;

    const md = [
      '- [x] Done task',
      '- [ ] Pending task',
      '',
      '==highlighted== and ++inserted++ with HTML[^1].',
      '',
      '*[HTML]: HyperText Markup Language',
      '',
      '[^1]: Footnote detail',
    ].join('\n');

    const result = compileMarkdown(md, settings);
    expect(result.html).toContain('type="checkbox"');
    expect(result.html).toContain('<mark>highlighted</mark>');
    expect(result.html).toContain('<ins>inserted</ins>');
    expect(result.html).toContain('<abbr');
    expect(result.html).toContain('Footnote detail');
  });

  it('renders KaTeX math and preserves mermaid blocks when enabled', () => {
    const settings = cloneDefaults();
    const md = [
      'Inline math $E = mc^2$ here.',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```mermaid',
      'graph TD;',
      '  A-->B;',
      '```',
    ].join('\n');

    const result = compileMarkdown(md, settings);
    expect(result.html).toContain('katex');
    expect(result.hasMermaid).toBe(true);
    expect(result.html).toContain('class="mermaid-block"');

    const container = document.createElement('div');
    container.innerHTML = result.html;
    const mermaidText = container.querySelector('.mermaid-block pre.mermaid-source code')?.textContent;
    expect(mermaidText?.trim()).toBe('graph TD;\n  A-->B;');
  });

  it('preserves Mermaid flowcharts with subgraphs, quotes, and arrows after DOMPurify', () => {
    const settings = cloneDefaults();
    const diagram = [
      'flowchart TD',
      '    subgraph APP["lib/app/ (Composition Root)"]',
      '        DI["di/ (GetIt Modules)"]',
      '    end',
      '    APP --> DI',
    ].join('\n');
    const md = `\`\`\`mermaid\n${diagram}\n\`\`\``;

    const result = compileMarkdown(md, settings);
    expect(result.hasMermaid).toBe(true);

    const container = document.createElement('div');
    container.innerHTML = result.html;
    const preserved = container.querySelector('.mermaid-block pre.mermaid-source code')?.textContent;
    expect(preserved?.trim()).toBe(diagram);
  });

  it('recognizes plantuml, puml, and uml blocks and encodes PlantUML source accurately', async () => {
    const settings = cloneDefaults();
    const md = [
      '```plantuml',
      '@startuml',
      'Alice -> Bob: Hello',
      '@enduml',
      '```',
      '',
      '```puml',
      'Bob -> Carol: Hi',
      '```',
    ].join('\n');

    const result = compileMarkdown(md, settings);
    expect(result.hasPlantUml).toBe(true);

    const container = document.createElement('div');
    container.innerHTML = result.html;
    expect(container.querySelectorAll('.plantuml-block')).toHaveLength(2);

    const encoded = await encodePlantUml('@startuml\nAlice -> Bob: Hello\n@enduml');
    expect(encoded).toBe('SoWkIImgAStDuNBCoKnELT2rKt3AJx9Iy4ZDoSddSaZDIm7A0G00');
  });

  it('sanitizes dangerous XSS payloads even when html option is enabled', () => {
    const settings = cloneDefaults();
    settings.compiler.options.html = true;

    const md = `Hello <script>alert(1)</script><img src="x" onerror="alert(2)"> <a href="javascript:alert(3)">bad</a>`;
    const result = compileMarkdown(md, settings);

    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('onerror');
    expect(result.html).not.toContain('javascript:');
  });
});

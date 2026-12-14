import 'katex/dist/katex.min.css';
import '../shared/themes/markdown-themes.css';
import './content.css';

import {
  attachCodeCopyButtons,
  compileMarkdown,
  renderMermaidBlocks,
  renderPlantUmlBlocks,
} from '../shared/compiler';
import { openPdfExportModal } from '../shared/pdf-export';
import {
  DEFAULT_PATH_REGEX,
  isDarkContentTheme,
  loadSettings,
  matchOriginRule,
  shouldRenderDocument,
} from '../shared/settings';
import type { AppSettings, RuntimeMessage, TabViewerState } from '../shared/types';
import { enhanceFileListing, isChromeFileListingPage } from './file-listing';

declare global {
  interface Window {
    __CHROMEX_MD_INIT__?: boolean;
  }
}

function isRawTextPage(): { isRaw: boolean; text: string } {
  const ct = (document.contentType || '').toLowerCase();
  const bodyChildren = document.body?.children ?? [];
  if (
    bodyChildren.length === 1 &&
    bodyChildren[0].tagName === 'PRE' &&
    (ct === '' || ct.startsWith('text/'))
  ) {
    return { isRaw: true, text: bodyChildren[0].textContent ?? '' };
  }
  if (
    (ct === 'text/markdown' || ct === 'text/x-markdown') &&
    document.body
  ) {
    return { isRaw: true, text: document.body.innerText ?? document.body.textContent ?? '' };
  }
  return { isRaw: false, text: '' };
}

async function run(): Promise<void> {
  if (window.__CHROMEX_MD_INIT__) return;
  window.__CHROMEX_MD_INIT__ = true;

  const settings = await loadSettings();

  // 1. Chrome native file:// directory listing
  if (isChromeFileListingPage()) {
    const fileRule = settings.origins['file://'];
    const regex = fileRule?.pathMatchingRegex ?? DEFAULT_PATH_REGEX;
    enhanceFileListing(regex, settings.explorer.showNonMarkdownFiles);
    setupRuntimeMessages({
      isMarkdownPage: false,
      isDirectoryListing: true,
      isRaw: false,
      url: location.href,
    });
    return;
  }

  // 2. Raw Markdown / text document
  const rawCheck = isRawTextPage();
  const matched = matchOriginRule(location.href, settings.origins);
  if (!matched) return;

  const allowed = shouldRenderDocument({
    url: location.href,
    contentType: document.contentType || '',
    isRawTextDocument: rawCheck.isRaw,
    rule: matched.rule,
  });
  if (!allowed) return;

  let rawSource = rawCheck.text;
  let isRawMode = false;
  let tocVisible = settings.content.toc;
  let currentSettings: AppSettings = settings;

  const viewerState: TabViewerState = {
    isMarkdownPage: true,
    isDirectoryListing: false,
    isRaw: false,
    url: location.href,
  };

  const renderPage = async (preserveScroll = false): Promise<void> => {
    const scrollY = window.scrollY;
    const isDark = isDarkContentTheme(currentSettings.theme.contentTheme);

    document.body.innerHTML = '';
    document.body.className = isDark
      ? 'chromex-viewer-active chromex-dark-bg'
      : 'chromex-viewer-active';

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'chromex-toolbar';

    const left = document.createElement('div');
    left.className = 'chromex-toolbar-left';
    const title = document.createElement('span');
    title.className = 'chromex-toolbar-title';
    title.textContent = decodeURIComponent(location.pathname.split('/').pop() || location.href);
    left.appendChild(title);

    const right = document.createElement('div');
    right.className = 'chromex-toolbar-right';

    const btnRaw = document.createElement('button');
    btnRaw.type = 'button';
    btnRaw.className = `chromex-btn ${isRawMode ? 'active' : ''}`;
    btnRaw.textContent = isRawMode ? 'Rendered' : 'Raw';
    btnRaw.addEventListener('click', () => {
      isRawMode = !isRawMode;
      viewerState.isRaw = isRawMode;
      void renderPage(false);
    });

    const btnCopy = document.createElement('button');
    btnCopy.type = 'button';
    btnCopy.className = 'chromex-btn';
    btnCopy.textContent = 'Copy MD';
    btnCopy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(rawSource);
      btnCopy.textContent = 'Copied!';
      setTimeout(() => {
        btnCopy.textContent = 'Copy MD';
      }, 1400);
    });

    const btnCopyPath = document.createElement('button');
    btnCopyPath.type = 'button';
    btnCopyPath.className = 'chromex-btn';
    btnCopyPath.textContent = 'Copy Path';
    btnCopyPath.title = 'Copy file path';
    btnCopyPath.addEventListener('click', async () => {
      const pathText =
        location.protocol === 'file:'
          ? decodeURIComponent(location.pathname)
          : location.href;
      await navigator.clipboard.writeText(pathText);
      btnCopyPath.textContent = 'Copied!';
      setTimeout(() => {
        btnCopyPath.textContent = 'Copy Path';
      }, 1400);
    });

    const btnPdf = document.createElement('button');
    btnPdf.type = 'button';
    btnPdf.className = 'chromex-btn';
    btnPdf.textContent = 'PDF';
    btnPdf.title = 'Export PDF';
    btnPdf.addEventListener('click', () => {
      openPdfExportModal({
        getTargetElement: () =>
          document.querySelector<HTMLElement>('.chromex-md-body, .chromex-raw-view'),
        getFileName: () =>
          decodeURIComponent(location.pathname.split('/').pop() || 'document'),
      });
    });

    const btnToc = document.createElement('button');
    btnToc.type = 'button';
    btnToc.className = `chromex-btn ${tocVisible ? 'active' : ''}`;
    btnToc.textContent = 'TOC';
    btnToc.addEventListener('click', () => {
      tocVisible = !tocVisible;
      void renderPage(true);
    });

    const btnExplorer = document.createElement('button');
    btnExplorer.type = 'button';
    btnExplorer.className = 'chromex-btn chromex-btn-primary';
    btnExplorer.textContent = 'Explorer';
    btnExplorer.addEventListener('click', () => {
      void chrome.runtime.sendMessage({ type: 'OPEN_EXPLORER' });
    });

    const btnOptions = document.createElement('button');
    btnOptions.type = 'button';
    btnOptions.className = 'chromex-btn';
    btnOptions.textContent = 'Settings';
    btnOptions.addEventListener('click', () => {
      void chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
    });

    right.append(btnRaw, btnCopy, btnCopyPath, btnPdf, btnToc, btnExplorer, btnOptions);
    toolbar.append(left, right);
    document.body.appendChild(toolbar);

    const layout = document.createElement('div');
    layout.className = 'chromex-viewer-layout';

    const main = document.createElement('main');
    main.className = 'chromex-viewer-main';

    if (isRawMode) {
      const pre = document.createElement('pre');
      pre.className = 'chromex-raw-view';
      pre.textContent = rawSource;
      main.appendChild(pre);
      layout.appendChild(main);
      document.body.appendChild(layout);
    } else {
      const compiled = compileMarkdown(rawSource, currentSettings);
      const article = document.createElement('article');
      article.className = 'chromex-md-body';
      article.setAttribute('data-md-theme', currentSettings.theme.contentTheme);
      article.setAttribute('data-md-width', currentSettings.theme.contentWidth);
      article.innerHTML = compiled.html;
      main.appendChild(article);
      layout.appendChild(main);

      if (tocVisible && currentSettings.content.toc && compiled.toc.length > 0) {
        const aside = document.createElement('aside');
        aside.className = 'chromex-toc-aside';
        const tocHeading = document.createElement('div');
        tocHeading.className = 'chromex-toc-title';
        tocHeading.textContent = 'Table of Contents';
        aside.appendChild(tocHeading);

        for (const item of compiled.toc) {
          const a = document.createElement('a');
          a.className = 'chromex-toc-link';
          a.href = `#${item.id}`;
          a.style.paddingLeft = `${6 + (item.level - 1) * 10}px`;
          a.textContent = item.text;
          aside.appendChild(a);
        }
        layout.appendChild(aside);
      }

      document.body.appendChild(layout);
      attachCodeCopyButtons(article);

      if (compiled.hasMermaid && currentSettings.content.mermaid) {
        await renderMermaidBlocks(article, isDark);
      }

      if (compiled.hasPlantUml && currentSettings.content.plantuml) {
        await renderPlantUmlBlocks(article, currentSettings.content.plantumlServer);
      }
    }

    if (preserveScroll) {
      window.scrollTo(0, scrollY);
    }
  };

  await renderPage();

  setupRuntimeMessages(viewerState, () => {
    isRawMode = !isRawMode;
    viewerState.isRaw = isRawMode;
    void renderPage(false);
    return isRawMode;
  });

  chrome.storage.onChanged.addListener(() => {
    void (async () => {
      currentSettings = await loadSettings();
      await renderPage(true);
    })();
  });

  // Autoreload polling
  window.setInterval(async () => {
    if (!currentSettings.content.autoreload || document.visibilityState !== 'visible') {
      return;
    }
    try {
      const res = await fetch(location.href, { cache: 'no-store' });
      const latest = await res.text();
      if (latest !== rawSource) {
        rawSource = latest;
        await renderPage(true);
      }
    } catch {
      // Ignore transient read errors (e.g. file:// fetch blocked without flag)
    }
  }, 2000);
}

function setupRuntimeMessages(
  state: TabViewerState,
  onToggleRaw?: () => boolean
): void {
  chrome.runtime.onMessage.addListener(
    (message: RuntimeMessage, _sender, sendResponse) => {
      if (message.type === 'GET_TAB_STATE') {
        sendResponse(state);
        return false;
      }
      if (message.type === 'TOGGLE_RAW' && onToggleRaw) {
        const isRaw = onToggleRaw();
        sendResponse({ isRaw });
        return false;
      }
      return false;
    }
  );
}

void run();

import './options.css';

import { clearBookmarkedFolders, clearRecentFolders } from '../explorer/handle-store';
import {
  applyUiTheme,
  createOriginRule,
  DEFAULT_PATH_REGEX,
  loadSettings,
  normalizeOriginPattern,
  saveOrigins,
  saveSyncSettings,
} from '../shared/settings';
import type {
  AppSettings,
  CompilerOptions,
  ContentSettings,
  ContentTheme,
  ContentWidth,
  ExtensionIconVariant,
  UiThemeMode,
} from '../shared/types';

const COMPILER_OPTION_KEYS: Array<keyof CompilerOptions> = [
  'abbr',
  'attrs',
  'breaks',
  'cjk',
  'deflist',
  'footnote',
  'html',
  'ins',
  'linkify',
  'mark',
  'sub',
  'sup',
  'tasklists',
  'typographer',
];

type ContentToggleKey = Exclude<keyof ContentSettings, 'plantumlServer'>;

const COMPILER_DESCRIPTIONS: Record<keyof CompilerOptions, string> = {
  abbr: 'Expand abbreviations defined with *[ABBR]: text.',
  attrs: 'Add custom classes or IDs using {.class #id} syntax.',
  breaks: 'Convert single line breaks into <br> tags.',
  cjk: 'Collapse soft line breaks between CJK characters.',
  deflist: 'Support term and definition lists (dl, dt, dd).',
  footnote: 'Enable footnote references [^1] and bottom notes.',
  html: 'Allow raw HTML tags in Markdown (sanitized via DOMPurify).',
  ins: 'Render ++inserted++ text as underlined <ins>.',
  linkify: 'Automatically turn plain URLs into clickable links.',
  mark: 'Highlight ==marked== text with <mark>.',
  sub: 'Render subscript syntax such as H~2~O.',
  sup: 'Render superscript syntax such as x^2^.',
  tasklists: 'Render interactive-style [ ] and [x] task checkboxes.',
  typographer: 'Convert straight quotes and dashes into typographic glyphs.',
};

const CONTENT_KEYS: ContentToggleKey[] = [
  'autoreload',
  'emoji',
  'mathjax',
  'mermaid',
  'plantuml',
  'syntax',
  'toc',
];

const CONTENT_DESCRIPTIONS: Record<ContentToggleKey, string> = {
  autoreload: 'Auto-refresh view when the source file changes on disk.',
  emoji: 'Convert shortcodes like :rocket: into Unicode emojis.',
  mathjax: 'Render inline ($...$) and block ($$...$$) LaTeX math.',
  mermaid: 'Render flowcharts and sequence diagrams in ```mermaid blocks.',
  plantuml: 'Render UML diagrams in ```plantuml, ```puml, or ```uml blocks.',
  syntax: 'Apply language syntax highlighting to fenced code blocks.',
  toc: 'Extract document headings for the Document Outline pane.',
};

let settings: AppSettings;

const toastEl = document.getElementById('toast') as HTMLElement;
const tabSettingsBtn = document.getElementById('tab-btn-settings') as HTMLButtonElement;
const tabAccessBtn = document.getElementById('tab-btn-access') as HTMLButtonElement;
const panelSettings = document.getElementById('panel-settings') as HTMLElement;
const panelAccess = document.getElementById('panel-access') as HTMLElement;
const btnOpenExplorer = document.getElementById('btn-open-explorer') as HTMLButtonElement;

// Theme controls
const selContentTheme = document.getElementById('sel-content-theme') as HTMLSelectElement;
const selContentWidth = document.getElementById('sel-content-width') as HTMLSelectElement;
const selExtensionIcon = document.getElementById('sel-extension-icon') as HTMLSelectElement;
const selUiTheme = document.getElementById('sel-ui-theme') as HTMLSelectElement;

// Compiler & Content containers
const compilerListEl = document.getElementById('compiler-options-list') as HTMLElement;
const contentListEl = document.getElementById('content-options-list') as HTMLElement;
const inputPlantumlServer = document.getElementById('input-plantuml-server') as HTMLInputElement;

// Explorer preferences
const inputIgnoredFolders = document.getElementById('input-ignored-folders') as HTMLInputElement;
const chkDefNonMd = document.getElementById('chk-def-non-md') as HTMLInputElement;
const chkDefHidden = document.getElementById('chk-def-hidden') as HTMLInputElement;
const btnClearRecent = document.getElementById('btn-clear-recent') as HTMLButtonElement;
const btnClearBookmarks = document.getElementById('btn-clear-bookmarks') as HTMLButtonElement;

// Access controls
const fileStatusBox = document.getElementById('file-access-status') as HTMLElement;
const chkFileContentType = document.getElementById('chk-file-content-type') as HTMLInputElement;
const chkFilePathMatch = document.getElementById('chk-file-path-match') as HTMLInputElement;
const inputFileRegex = document.getElementById('input-file-regex') as HTMLInputElement;
const inputAddSite = document.getElementById('input-add-site') as HTMLInputElement;
const btnAddSite = document.getElementById('btn-add-site') as HTMLButtonElement;
const siteRulesListEl = document.getElementById('site-rules-list') as HTMLElement;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 1600);
}

function createToggleRow(
  labelText: string,
  checked: boolean,
  onChange: (next: boolean) => Promise<void>,
  description?: string
): HTMLLabelElement {
  const row = document.createElement('label');
  row.className = description ? 'toggle-row has-desc' : 'toggle-row';

  const sw = document.createElement('span');
  sw.className = 'switch';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => {
    void onChange(input.checked);
  });

  const slider = document.createElement('span');
  slider.className = 'slider';

  sw.append(input, slider);

  if (description) {
    const textWrap = document.createElement('span');
    textWrap.className = 'toggle-text';

    const titleEl = document.createElement('span');
    titleEl.className = 'toggle-title';
    titleEl.textContent = labelText;

    const descEl = document.createElement('span');
    descEl.className = 'toggle-desc';
    descEl.textContent = description;

    textWrap.append(titleEl, descEl);
    row.append(sw, textWrap);
  } else {
    const label = document.createElement('span');
    label.textContent = labelText;
    row.append(sw, label);
  }

  return row;
}

async function init(): Promise<void> {
  settings = await loadSettings();
  applyUiTheme(settings.theme.uiTheme);

  bindTabs();
  renderThemeSection();
  renderCompilerSection();
  renderContentSection();
  renderExplorerSection();
  await renderFileAccessSection();
  renderSiteAccessSection();
}

function bindTabs(): void {
  const switchTab = (tab: 'settings' | 'access') => {
    const isSettings = tab === 'settings';
    tabSettingsBtn.classList.toggle('active', isSettings);
    tabAccessBtn.classList.toggle('active', !isSettings);
    panelSettings.hidden = !isSettings;
    panelAccess.hidden = isSettings;
  };

  tabSettingsBtn.addEventListener('click', () => switchTab('settings'));
  tabAccessBtn.addEventListener('click', () => switchTab('access'));

  btnOpenExplorer.addEventListener('click', () => {
    const url =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('explorer.html')
        : 'explorer.html';
    window.open(url, '_blank');
  });
}

function renderThemeSection(): void {
  selContentTheme.value = settings.theme.contentTheme;
  selContentWidth.value = settings.theme.contentWidth;
  selExtensionIcon.value = settings.theme.extensionIcon;
  selUiTheme.value = settings.theme.uiTheme;

  selContentTheme.addEventListener('change', async () => {
    settings.theme.contentTheme = selContentTheme.value as ContentTheme;
    await saveSyncSettings({ theme: settings.theme });
    showToast('Saved Content Theme');
  });

  selContentWidth.addEventListener('change', async () => {
    settings.theme.contentWidth = selContentWidth.value as ContentWidth;
    await saveSyncSettings({ theme: settings.theme });
    showToast('Saved Content Width');
  });

  selExtensionIcon.addEventListener('change', async () => {
    settings.theme.extensionIcon = selExtensionIcon.value as ExtensionIconVariant;
    await saveSyncSettings({ theme: settings.theme });
    showToast('Updated Extension Icon');
  });

  selUiTheme.addEventListener('change', async () => {
    settings.theme.uiTheme = selUiTheme.value as UiThemeMode;
    applyUiTheme(settings.theme.uiTheme);
    await saveSyncSettings({ theme: settings.theme });
    showToast('Saved UI Theme');
  });
}

function renderCompilerSection(): void {
  compilerListEl.innerHTML = '';
  for (const key of COMPILER_OPTION_KEYS) {
    const row = createToggleRow(
      key,
      settings.compiler.options[key],
      async (next) => {
        settings.compiler.options[key] = next;
        await saveSyncSettings({ compiler: settings.compiler });
        showToast(`Updated compiler.${key}`);
      },
      COMPILER_DESCRIPTIONS[key]
    );
    compilerListEl.appendChild(row);
  }
}

function renderContentSection(): void {
  contentListEl.innerHTML = '';
  for (const key of CONTENT_KEYS) {
    const row = createToggleRow(
      key,
      settings.content[key],
      async (next) => {
        settings.content[key] = next;
        await saveSyncSettings({ content: settings.content });
        showToast(`Updated content.${key}`);
      },
      CONTENT_DESCRIPTIONS[key]
    );
    contentListEl.appendChild(row);
  }

  inputPlantumlServer.value = settings.content.plantumlServer;
  inputPlantumlServer.addEventListener('change', async () => {
    settings.content.plantumlServer =
      inputPlantumlServer.value.trim().replace(/\/+$/, '') || 'https://www.plantuml.com/plantuml';
    inputPlantumlServer.value = settings.content.plantumlServer;
    await saveSyncSettings({ content: settings.content });
    showToast('Saved PlantUML Server URL');
  });
}

function renderExplorerSection(): void {
  inputIgnoredFolders.value = settings.explorer.ignoredFolders.join(', ');
  chkDefNonMd.checked = settings.explorer.showNonMarkdownFiles;
  chkDefHidden.checked = settings.explorer.showHiddenFolders;

  inputIgnoredFolders.addEventListener('change', async () => {
    settings.explorer.ignoredFolders = inputIgnoredFolders.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await saveSyncSettings({ explorer: settings.explorer });
    showToast('Saved ignored folders');
  });

  chkDefNonMd.addEventListener('change', async () => {
    settings.explorer.showNonMarkdownFiles = chkDefNonMd.checked;
    await saveSyncSettings({ explorer: settings.explorer });
    showToast('Saved Explorer settings');
  });

  chkDefHidden.addEventListener('change', async () => {
    settings.explorer.showHiddenFolders = chkDefHidden.checked;
    await saveSyncSettings({ explorer: settings.explorer });
    showToast('Saved Explorer settings');
  });

  btnClearRecent.addEventListener('click', async () => {
    await clearRecentFolders();
    showToast('Cleared Recent Folders');
  });

  btnClearBookmarks.addEventListener('click', async () => {
    await clearBookmarkedFolders();
    showToast('Cleared all Bookmarked Folders');
  });
}

async function renderFileAccessSection(): Promise<void> {
  let allowed = false;
  if (typeof chrome !== 'undefined' && chrome.extension?.isAllowedFileSchemeAccess) {
    allowed = await chrome.extension.isAllowedFileSchemeAccess();
  }

  fileStatusBox.innerHTML = '';
  fileStatusBox.className = `status-box ${allowed ? 'ok' : 'warn'}`;

  const msg = document.createElement('span');
  msg.textContent = allowed
    ? 'Access to file:// URLs is enabled in Chrome.'
    : '"Allow access to file URLs" is disabled. Enable it on the Extension Details page to view local file:// links directly.';
  fileStatusBox.appendChild(msg);

  if (!allowed && typeof chrome !== 'undefined' && chrome.runtime?.id) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-btn';
    btn.textContent = 'Open Extension Settings';
    btn.addEventListener('click', () => {
      void chrome.runtime.sendMessage({ type: 'OPEN_EXTENSIONS_PAGE' });
    });
    fileStatusBox.appendChild(btn);
  }

  const fileRule = settings.origins['file://'] ?? createOriginRule();
  settings.origins['file://'] = fileRule;

  chkFileContentType.checked = fileRule.contentTypeDetection;
  chkFilePathMatch.checked = fileRule.pathMatchingEnabled;
  inputFileRegex.value = fileRule.pathMatchingRegex;

  chkFileContentType.addEventListener('change', async () => {
    fileRule.contentTypeDetection = chkFileContentType.checked;
    await saveOrigins(settings.origins);
    showToast('Updated File Access');
  });

  chkFilePathMatch.addEventListener('change', async () => {
    fileRule.pathMatchingEnabled = chkFilePathMatch.checked;
    await saveOrigins(settings.origins);
    showToast('Updated File Access');
  });

  inputFileRegex.addEventListener('change', async () => {
    fileRule.pathMatchingRegex = inputFileRegex.value.trim() || DEFAULT_PATH_REGEX;
    inputFileRegex.value = fileRule.pathMatchingRegex;
    await saveOrigins(settings.origins);
    showToast('Updated RegExp for file://');
  });
}

function renderSiteAccessSection(): void {
  siteRulesListEl.innerHTML = '';
  const entries = Object.entries(settings.origins).filter(([pattern]) => pattern !== 'file://');

  for (const [pattern, rule] of entries) {
    const card = document.createElement('div');
    card.className = 'card card-spaced';

    const header = document.createElement('div');
    header.className = 'origin-header';

    const title = document.createElement('span');
    title.className = 'origin-title';
    title.textContent = pattern;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'opt-btn';
    removeBtn.textContent = 'REMOVE';
    removeBtn.addEventListener('click', async () => {
      if (typeof chrome !== 'undefined' && chrome.permissions?.remove) {
        try {
          await chrome.permissions.remove({ origins: [pattern] });
        } catch {
          // Ignore if permission was already revoked manually
        }
      }
      delete settings.origins[pattern];
      await saveOrigins(settings.origins);
      renderSiteAccessSection();
      showToast(`Removed ${pattern}`);
    });

    header.append(title, removeBtn);

    // Line 1: Content Type Detection
    const line1 = document.createElement('div');
    line1.className = 'rule-line';
    const ctToggle = createToggleRow('', rule.contentTypeDetection, async (next) => {
      rule.contentTypeDetection = next;
      await saveOrigins(settings.origins);
      showToast(`Updated ${pattern}`);
    });
    const ctText = document.createElement('span');
    ctText.className = 'rule-label';
    ctText.innerHTML =
      'Content Type Detection: <span class="mono-inline">text/markdown, text/x-markdown, text/plain</span>';
    line1.append(ctToggle, ctText);

    // Line 2: Path Matching RegExp
    const line2 = document.createElement('div');
    line2.className = 'rule-line';
    const pmToggle = createToggleRow('', rule.pathMatchingEnabled, async (next) => {
      rule.pathMatchingEnabled = next;
      await saveOrigins(settings.origins);
      showToast(`Updated ${pattern}`);
    });
    const pmLabel = document.createElement('span');
    pmLabel.className = 'rule-label';
    pmLabel.textContent = 'Path Matching RegExp:';

    const regexInput = document.createElement('input');
    regexInput.type = 'text';
    regexInput.className = 'underline-input';
    regexInput.value = rule.pathMatchingRegex;
    regexInput.addEventListener('change', async () => {
      rule.pathMatchingRegex = regexInput.value.trim() || DEFAULT_PATH_REGEX;
      regexInput.value = rule.pathMatchingRegex;
      await saveOrigins(settings.origins);
      showToast(`Updated RegExp for ${pattern}`);
    });

    line2.append(pmToggle, pmLabel, regexInput);
    card.append(header, line1, line2);
    siteRulesListEl.appendChild(card);
  }
}

btnAddSite.addEventListener('click', () => void handleAddSite());
inputAddSite.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void handleAddSite();
});

async function handleAddSite(): Promise<void> {
  const pattern = normalizeOriginPattern(inputAddSite.value);
  if (!pattern || pattern === 'file://') {
    showToast('Invalid URL or origin pattern');
    return;
  }

  if (typeof chrome !== 'undefined' && chrome.permissions?.request) {
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (!granted) {
      showToast('Permission denied for this origin');
      return;
    }
  }

  if (!settings.origins[pattern]) {
    settings.origins[pattern] = createOriginRule();
    await saveOrigins(settings.origins);
  }

  inputAddSite.value = '';
  renderSiteAccessSection();
  showToast(`Added ${pattern}`);
}

void init();

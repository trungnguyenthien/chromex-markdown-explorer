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

const CONTENT_KEYS: Array<keyof ContentSettings> = [
  'autoreload',
  'emoji',
  'mathjax',
  'mermaid',
  'syntax',
  'toc',
];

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
  onChange: (next: boolean) => Promise<void>
): HTMLLabelElement {
  const row = document.createElement('label');
  row.className = 'toggle-row';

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

  const label = document.createElement('span');
  label.textContent = labelText;

  sw.append(input, slider);
  row.append(sw, label);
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
    showToast('Đã lưu Content Theme');
  });

  selContentWidth.addEventListener('change', async () => {
    settings.theme.contentWidth = selContentWidth.value as ContentWidth;
    await saveSyncSettings({ theme: settings.theme });
    showToast('Đã lưu Content Width');
  });

  selExtensionIcon.addEventListener('change', async () => {
    settings.theme.extensionIcon = selExtensionIcon.value as ExtensionIconVariant;
    await saveSyncSettings({ theme: settings.theme });
    showToast('Đã cập nhật Extension Icon');
  });

  selUiTheme.addEventListener('change', async () => {
    settings.theme.uiTheme = selUiTheme.value as UiThemeMode;
    applyUiTheme(settings.theme.uiTheme);
    await saveSyncSettings({ theme: settings.theme });
    showToast('Đã lưu UI Theme');
  });
}

function renderCompilerSection(): void {
  compilerListEl.innerHTML = '';
  for (const key of COMPILER_OPTION_KEYS) {
    const row = createToggleRow(key, settings.compiler.options[key], async (next) => {
      settings.compiler.options[key] = next;
      await saveSyncSettings({ compiler: settings.compiler });
      showToast(`Đã cập nhật compiler.${key}`);
    });
    compilerListEl.appendChild(row);
  }
}

function renderContentSection(): void {
  contentListEl.innerHTML = '';
  for (const key of CONTENT_KEYS) {
    const row = createToggleRow(key, settings.content[key], async (next) => {
      settings.content[key] = next;
      await saveSyncSettings({ content: settings.content });
      showToast(`Đã cập nhật content.${key}`);
    });
    contentListEl.appendChild(row);
  }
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
    showToast('Đã lưu danh sách thư mục bỏ qua');
  });

  chkDefNonMd.addEventListener('change', async () => {
    settings.explorer.showNonMarkdownFiles = chkDefNonMd.checked;
    await saveSyncSettings({ explorer: settings.explorer });
    showToast('Đã lưu cấu hình Explorer');
  });

  chkDefHidden.addEventListener('change', async () => {
    settings.explorer.showHiddenFolders = chkDefHidden.checked;
    await saveSyncSettings({ explorer: settings.explorer });
    showToast('Đã lưu cấu hình Explorer');
  });

  btnClearRecent.addEventListener('click', async () => {
    await clearRecentFolders();
    showToast('Đã xóa lịch sử Recent Folders');
  });

  btnClearBookmarks.addEventListener('click', async () => {
    await clearBookmarkedFolders();
    showToast('Đã xóa toàn bộ Bookmarked Folders');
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
    ? 'Quyền truy cập file:// đã được bật trên Chrome.'
    : 'Chưa bật "Allow access to file URLs". Hãy bật quyền này trong trang quản lý Extension để đọc trực tiếp file://.';
  fileStatusBox.appendChild(msg);

  if (!allowed && typeof chrome !== 'undefined' && chrome.runtime?.id) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-btn';
    btn.textContent = 'Mở cài đặt Extension';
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
    showToast('Đã cập nhật File Access');
  });

  chkFilePathMatch.addEventListener('change', async () => {
    fileRule.pathMatchingEnabled = chkFilePathMatch.checked;
    await saveOrigins(settings.origins);
    showToast('Đã cập nhật File Access');
  });

  inputFileRegex.addEventListener('change', async () => {
    fileRule.pathMatchingRegex = inputFileRegex.value.trim() || DEFAULT_PATH_REGEX;
    inputFileRegex.value = fileRule.pathMatchingRegex;
    await saveOrigins(settings.origins);
    showToast('Đã cập nhật RegExp cho file://');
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
      showToast(`Đã xóa ${pattern}`);
    });

    header.append(title, removeBtn);

    // Line 1: Content Type Detection
    const line1 = document.createElement('div');
    line1.className = 'rule-line';
    const ctToggle = createToggleRow('', rule.contentTypeDetection, async (next) => {
      rule.contentTypeDetection = next;
      await saveOrigins(settings.origins);
      showToast(`Đã cập nhật ${pattern}`);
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
      showToast(`Đã cập nhật ${pattern}`);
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
      showToast(`Đã cập nhật RegExp cho ${pattern}`);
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
    showToast('URL / Origin không hợp lệ');
    return;
  }

  if (typeof chrome !== 'undefined' && chrome.permissions?.request) {
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (!granted) {
      showToast('Người dùng từ chối cấp quyền cho origin này');
      return;
    }
  }

  if (!settings.origins[pattern]) {
    settings.origins[pattern] = createOriginRule();
    await saveOrigins(settings.origins);
  }

  inputAddSite.value = '';
  renderSiteAccessSection();
  showToast(`Đã thêm ${pattern}`);
}

void init();

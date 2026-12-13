import './popup.css';

import { applyUiTheme, loadSettings, saveSyncSettings } from '../shared/settings';
import type {
  AppSettings,
  ContentSettings,
  ContentTheme,
  ContentWidth,
  TabViewerState,
} from '../shared/types';

const QUICK_TOGGLES: Array<keyof ContentSettings> = [
  'autoreload',
  'toc',
  'syntax',
  'mermaid',
  'mathjax',
  'emoji',
];

let settings: AppSettings;
let activeTabId: number | null = null;

const btnOpenExplorer = document.getElementById('btn-open-explorer') as HTMLButtonElement;
const btnOpenSidepanel = document.getElementById('btn-open-sidepanel') as HTMLButtonElement;
const btnOpenOptions = document.getElementById('btn-open-options') as HTMLButtonElement;
const tabBox = document.getElementById('tab-box') as HTMLElement;
const tabStatus = document.getElementById('tab-status') as HTMLElement;
const btnToggleRaw = document.getElementById('btn-toggle-raw') as HTMLButtonElement;
const selTheme = document.getElementById('pop-theme') as HTMLSelectElement;
const selWidth = document.getElementById('pop-width') as HTMLSelectElement;
const togglesGrid = document.getElementById('pop-toggles') as HTMLElement;

async function init(): Promise<void> {
  settings = await loadSettings();
  applyUiTheme(settings.theme.uiTheme);

  selTheme.value = settings.theme.contentTheme;
  selWidth.value = settings.theme.contentWidth;

  selTheme.addEventListener('change', async () => {
    settings.theme.contentTheme = selTheme.value as ContentTheme;
    await saveSyncSettings({ theme: settings.theme });
  });

  selWidth.addEventListener('change', async () => {
    settings.theme.contentWidth = selWidth.value as ContentWidth;
    await saveSyncSettings({ theme: settings.theme });
  });

  renderQuickToggles();
  await detectActiveTabState();
  bindNavigation();
}

function renderQuickToggles(): void {
  togglesGrid.innerHTML = '';
  for (const key of QUICK_TOGGLES) {
    const label = document.createElement('label');
    label.className = 'toggle-item';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = settings.content[key];
    chk.addEventListener('change', async () => {
      settings.content[key] = chk.checked;
      await saveSyncSettings({ content: settings.content });
    });

    const text = document.createElement('span');
    text.textContent = key;

    label.append(chk, text);
    togglesGrid.appendChild(label);
  }
}

async function detectActiveTabState(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  activeTabId = tab.id;

  try {
    const res = (await chrome.tabs.sendMessage(tab.id, {
      type: 'GET_TAB_STATE',
    })) as TabViewerState | undefined;

    if (res?.isMarkdownPage) {
      tabBox.hidden = false;
      tabStatus.textContent = res.isRaw ? 'Đang xem: Raw Markdown' : 'Đang xem: Rendered Markdown';
      btnToggleRaw.hidden = false;
      btnToggleRaw.textContent = res.isRaw ? 'Render' : 'View Raw';
    } else if (res?.isDirectoryListing) {
      tabBox.hidden = false;
      tabStatus.textContent = 'Đang xem: Thư mục file://';
      btnToggleRaw.hidden = true;
    }
  } catch {
    // Active tab does not have content script injected
    tabBox.hidden = true;
  }
}

function bindNavigation(): void {
  btnOpenExplorer.addEventListener('click', async () => {
    const url = chrome.runtime.getURL('explorer.html');
    await chrome.tabs.create({ url });
    window.close();
  });

  btnOpenSidepanel.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  });

  btnOpenOptions.addEventListener('click', async () => {
    await chrome.runtime.openOptionsPage();
    window.close();
  });

  btnToggleRaw.addEventListener('click', async () => {
    if (activeTabId === null) return;
    try {
      const res = (await chrome.tabs.sendMessage(activeTabId, {
        type: 'TOGGLE_RAW',
      })) as { isRaw: boolean } | undefined;
      if (res) {
        tabStatus.textContent = res.isRaw ? 'Đang xem: Raw Markdown' : 'Đang xem: Rendered Markdown';
        btnToggleRaw.textContent = res.isRaw ? 'Render' : 'View Raw';
      }
    } catch {
      // Ignore if tab navigated away
    }
  });
}

void init();

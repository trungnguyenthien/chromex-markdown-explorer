import { loadSettings, matchOriginRule } from '../shared/settings';
import type { ExtensionIconVariant, RuntimeMessage } from '../shared/types';

function getIconPaths(variant: ExtensionIconVariant): Record<string, string> {
  const key = variant.toLowerCase();
  return {
    '16': `icons/icon-${key}-16.png`,
    '48': `icons/icon-${key}-48.png`,
    '128': `icons/icon-${key}-128.png`,
  };
}

async function syncExtensionIcon(): Promise<void> {
  const settings = await loadSettings();
  await chrome.action.setIcon({
    path: getIconPaths(settings.theme.extensionIcon),
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void syncExtensionIcon();
});

chrome.runtime.onStartup.addListener(() => {
  void syncExtensionIcon();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync' && changes.theme) {
    void syncExtensionIcon();
  }
});

chrome.action.onClicked.addListener(async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('explorer.html') });
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const url = tab.url;
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) {
    return;
  }

  const settings = await loadSettings();
  const matched = matchOriginRule(url, settings.origins);
  if (!matched) return;

  const hasPerm = await chrome.permissions.contains({
    origins: [matched.pattern],
  });
  if (!hasPerm) return;

  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content.css'],
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  } catch (err) {
    console.warn('Could not inject Markdown Explorer content script:', err);
  }
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'OPEN_EXPLORER': {
        await chrome.tabs.create({ url: chrome.runtime.getURL('explorer.html') });
        sendResponse({ ok: true });
        break;
      }
      case 'OPEN_OPTIONS': {
        await chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
        break;
      }
      case 'OPEN_EXTENSIONS_PAGE': {
        await chrome.tabs.create({
          url: `chrome://extensions/?id=${chrome.runtime.id}`,
        });
        sendResponse({ ok: true });
        break;
      }
      default:
        sendResponse({ ok: false });
    }
  })();
  return true;
});

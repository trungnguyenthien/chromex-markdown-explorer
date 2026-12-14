import 'katex/dist/katex.min.css';
import '../shared/themes/markdown-themes.css';
import './explorer.css';

import bookFileIconUrl from '../shared/assets/book-file-icon.png?inline';
import folderIconUrl from '../shared/assets/folder-icon.png?inline';
import hiddenFileIconUrl from '../shared/assets/hidden-file-icon.png?inline';
import hiddenFolderIconUrl from '../shared/assets/hidden-folder-icon.png?inline';

import {
  attachCodeCopyButtons,
  compileMarkdown,
  renderMermaidBlocks,
  renderPlantUmlBlocks,
} from '../shared/compiler';
import { openPdfExportModal } from '../shared/pdf-export';
import {
  applyUiTheme,
  DEFAULT_PATH_REGEX,
  isDarkContentTheme,
  loadSettings,
  saveSyncSettings,
} from '../shared/settings';
import type {
  AppSettings,
  BookmarkedFolderRecord,
  ExplorerSessionSnapshot,
  RecentFolderRecord,
  TocItem,
  TreeNode,
} from '../shared/types';
import { AssetResolver } from './asset-resolver';
import {
  filterTreeNodes,
  normalizeRelativePath,
  readDirectoryChildren,
  resolveFileHandleByPath,
} from './file-tree';
import {
  ensureDirectoryPermission,
  findBookmarkByHandle,
  hasDirectoryReadPermission,
  listBookmarkedFolders,
  listRecentFolders,
  loadLastRootHandle,
  removeBookmarkedFolder,
  removeRecentFolder,
  saveLastRootHandle,
  saveRecentFolder,
  toggleBookmarkFolder,
} from './handle-store';

interface ExplorerState {
  settings: AppSettings;
  rootHandle: FileSystemDirectoryHandle | null;
  rootNodes: TreeNode[];
  bookmarks: BookmarkedFolderRecord[];
  selectedPath: string | null;
  selectedFileHandle: FileSystemFileHandle | null;
  rawSource: string;
  isRawMode: boolean;
  searchQuery: string;
  tocOpen: boolean;
  currentToc: TocItem[];
  sidebarOpen: boolean;
  lastModified: number;
  lastSize: number;
}

const isSidepanel = new URLSearchParams(location.search).get('mode') === 'sidepanel' ||
  location.pathname.endsWith('sidepanel.html');

if (isSidepanel) {
  document.body.classList.add('sidepanel-mode');
}

const SESSION_STORAGE_KEY = 'chromex-md-explorer-session';
const BOOKMARKS_COLLAPSED_KEY = 'chromex-md-bookmarks-collapsed';
const OUTLINE_OPEN_KEY = 'chromex-md-outline-open';

function createFolderIconHtml(isHidden = false): string {
  const src = isHidden ? hiddenFolderIconUrl : folderIconUrl;
  const extraClass = isHidden ? ' hidden-icon-img' : '';
  return `<img class="tree-icon-img folder-icon-img${extraClass}" src="${src}" alt="" aria-hidden="true" />`;
}

function createFileIconHtml(isHidden = false): string {
  const src = isHidden ? hiddenFileIconUrl : bookFileIconUrl;
  const extraClass = isHidden ? ' hidden-icon-img' : '';
  return `<img class="tree-icon-img file-icon-img${extraClass}" src="${src}" alt="" aria-hidden="true" />`;
}

const assetResolver = new AssetResolver();
let state: ExplorerState;
let autoreloadTimer: number | null = null;
let scrollSaveTimer: number | null = null;
let isRestoringSession = false;

// DOM elements
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar') as HTMLButtonElement;
const btnOpenFolder = document.getElementById('btn-open-folder') as HTMLButtonElement;
const btnBookmarkFolder = document.getElementById('btn-bookmark-folder') as HTMLButtonElement;
const btnEmptyOpen = document.getElementById('btn-empty-open') as HTMLButtonElement;
const btnRawToggle = document.getElementById('btn-raw-toggle') as HTMLButtonElement;
const btnCopyMd = document.getElementById('btn-copy-md') as HTMLButtonElement;
const btnCopyPath = document.getElementById('btn-copy-path') as HTMLButtonElement;
const btnExportPdf = document.getElementById('btn-export-pdf') as HTMLButtonElement;
const btnToggleToc = document.getElementById('btn-toggle-toc') as HTMLButtonElement;
const btnCloseNav = document.getElementById('btn-close-nav');
const btnCloseToc = document.getElementById('btn-close-toc');
const btnOptions = document.getElementById('btn-options') as HTMLButtonElement;
const bookmarksSectionEl = document.getElementById('bookmarks-section') as HTMLElement;
const btnToggleBookmarks = document.getElementById('btn-toggle-bookmarks') as HTMLButtonElement;
const searchInput = document.getElementById('tree-search') as HTMLInputElement;
const chkShowNonMd = document.getElementById('chk-show-non-md') as HTMLInputElement;
const chkShowHidden = document.getElementById('chk-show-hidden') as HTMLInputElement;
const bookmarksListEl = document.getElementById('bookmarks-list') as HTMLElement;
const recentListEl = document.getElementById('recent-list') as HTMLElement;
const treeContainerEl = document.getElementById('tree-container') as HTMLElement;
const breadcrumbEl = document.getElementById('breadcrumb') as HTMLElement;
const workspaceEl = document.querySelector<HTMLElement>('.workspace');
const sidebarLeftEl = document.getElementById('sidebar-left') as HTMLElement;
const mainViewerEl = document.getElementById('main-viewer') as HTMLElement;
const emptyStateEl = document.getElementById('empty-state') as HTMLElement;
const viewerContentEl = document.getElementById('viewer-content') as HTMLElement;
const sidebarTocEl = document.getElementById('sidebar-toc') as HTMLElement;
const tocListEl = document.getElementById('toc-list') as HTMLElement;
const statusFileInfoEl = document.getElementById('status-file-info');
const statusThemeInfoEl = document.getElementById('status-theme-info');

function flashButtonLabel(btn: HTMLButtonElement, tempText: string): void {
  const labelEl = btn.querySelector<HTMLElement>('.ribbon-label') ?? btn;
  const orig = labelEl.textContent;
  labelEl.textContent = tempText;
  setTimeout(() => {
    labelEl.textContent = orig;
  }, 1400);
}

function updateStatusBar(): void {
  if (statusThemeInfoEl) {
    statusThemeInfoEl.textContent = `${state.settings.theme.contentTheme} · ${state.settings.theme.contentWidth}`;
  }
  if (!statusFileInfoEl) return;
  if (!state.selectedPath) {
    statusFileInfoEl.textContent = state.rootHandle ? `Folder: ${state.rootHandle.name}` : 'Ready';
    return;
  }
  const lines = state.rawSource ? state.rawSource.split('\n').length : 0;
  const words = state.rawSource.trim() ? state.rawSource.trim().split(/\s+/).length : 0;
  statusFileInfoEl.textContent = `${lines} lines · ${words} words`;
}

function getActivePathRegex(): string {
  return state.settings.origins['file://']?.pathMatchingRegex ?? DEFAULT_PATH_REGEX;
}

function loadInitialOutlineOpen(defaultOpen: boolean): boolean {
  try {
    const saved = localStorage.getItem(OUTLINE_OPEN_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage errors
  }
  return defaultOpen;
}

async function init(): Promise<void> {
  const settings = await loadSettings();
  applyUiTheme(settings.theme.uiTheme);

  state = {
    settings,
    rootHandle: null,
    rootNodes: [],
    bookmarks: [],
    selectedPath: null,
    selectedFileHandle: null,
    rawSource: '',
    isRawMode: false,
    searchQuery: '',
    tocOpen: settings.content.toc && !isSidepanel && loadInitialOutlineOpen(true),
    currentToc: [],
    sidebarOpen: true,
    lastModified: 0,
    lastSize: 0,
  };

  chkShowNonMd.checked = settings.explorer.showNonMarkdownFiles;
  chkShowHidden.checked = settings.explorer.showHiddenFolders;
  syncSidebarVisibility();
  initBookmarksCollapse();
  bindEvents();
  await Promise.all([renderBookmarkedFolders(), renderRecentFolders()]);
  await syncRootBookmarkButton();
  renderToc([]);
  updateStatusBar();
  await restoreLastSession();
  startAutoreloadLoop();
}

const EDGE_HOVER_TRIGGER_PX = 18;
const PEEK_HIDE_DELAY_MS = 180;
const PEEK_CLOSE_COOLDOWN_MS = 320;

let leftPeekHideTimer: number | null = null;
let rightPeekHideTimer: number | null = null;
let leftPeekCooldownUntil = 0;
let rightPeekCooldownUntil = 0;
let isPointerInsideLeftPane = false;
let isPointerInsideRightPane = false;

function closeLeftPeek(withCooldown = false): void {
  if (leftPeekHideTimer !== null) {
    window.clearTimeout(leftPeekHideTimer);
    leftPeekHideTimer = null;
  }
  sidebarLeftEl.classList.remove('peek-open');
  if (withCooldown) {
    leftPeekCooldownUntil = Date.now() + PEEK_CLOSE_COOLDOWN_MS;
  }
}

function closeRightPeek(withCooldown = false): void {
  if (rightPeekHideTimer !== null) {
    window.clearTimeout(rightPeekHideTimer);
    rightPeekHideTimer = null;
  }
  sidebarTocEl.classList.remove('peek-open');
  if (withCooldown) {
    rightPeekCooldownUntil = Date.now() + PEEK_CLOSE_COOLDOWN_MS;
  }
}

function openLeftPeek(): void {
  if (state.sidebarOpen || Date.now() < leftPeekCooldownUntil) return;
  if (leftPeekHideTimer !== null) {
    window.clearTimeout(leftPeekHideTimer);
    leftPeekHideTimer = null;
  }
  sidebarLeftEl.classList.add('peek-open');
}

function scheduleLeftPeekHide(): void {
  if (isPointerInsideLeftPane || document.activeElement === searchInput) return;
  if (leftPeekHideTimer !== null) return;
  leftPeekHideTimer = window.setTimeout(() => {
    leftPeekHideTimer = null;
    if (!isPointerInsideLeftPane && document.activeElement !== searchInput) {
      closeLeftPeek(false);
    }
  }, PEEK_HIDE_DELAY_MS);
}

function openRightPeek(): void {
  if (
    state.tocOpen ||
    !state.settings.content.toc ||
    isSidepanel ||
    Date.now() < rightPeekCooldownUntil
  ) {
    return;
  }
  if (rightPeekHideTimer !== null) {
    window.clearTimeout(rightPeekHideTimer);
    rightPeekHideTimer = null;
  }
  sidebarTocEl.classList.add('peek-open');
  updateTocScrollSpy();
}

function scheduleRightPeekHide(): void {
  if (isPointerInsideRightPane) return;
  if (rightPeekHideTimer !== null) return;
  rightPeekHideTimer = window.setTimeout(() => {
    rightPeekHideTimer = null;
    if (!isPointerInsideRightPane) {
      closeRightPeek(false);
    }
  }, PEEK_HIDE_DELAY_MS);
}

function initEdgeHoverPeek(): void {
  workspaceEl?.addEventListener('mousemove', (e) => {
    const rect = workspaceEl.getBoundingClientRect();

    if (!state.sidebarOpen) {
      if (e.clientX - rect.left <= EDGE_HOVER_TRIGGER_PX) {
        openLeftPeek();
      } else if (
        sidebarLeftEl.classList.contains('peek-open') &&
        !sidebarLeftEl.contains(e.target as Node) &&
        e.clientX > sidebarLeftEl.getBoundingClientRect().right + 8
      ) {
        scheduleLeftPeekHide();
      }
    }

    if (!state.tocOpen && state.settings.content.toc && !isSidepanel) {
      if (rect.right - e.clientX <= EDGE_HOVER_TRIGGER_PX) {
        openRightPeek();
      } else if (
        sidebarTocEl.classList.contains('peek-open') &&
        !sidebarTocEl.contains(e.target as Node) &&
        e.clientX < sidebarTocEl.getBoundingClientRect().left - 8
      ) {
        scheduleRightPeekHide();
      }
    }
  });

  sidebarLeftEl.addEventListener('mouseenter', () => {
    isPointerInsideLeftPane = true;
    if (leftPeekHideTimer !== null) {
      window.clearTimeout(leftPeekHideTimer);
      leftPeekHideTimer = null;
    }
  });

  sidebarLeftEl.addEventListener('mouseleave', () => {
    isPointerInsideLeftPane = false;
    if (!state.sidebarOpen && sidebarLeftEl.classList.contains('peek-open')) {
      scheduleLeftPeekHide();
    }
  });

  sidebarTocEl.addEventListener('mouseenter', () => {
    isPointerInsideRightPane = true;
    if (rightPeekHideTimer !== null) {
      window.clearTimeout(rightPeekHideTimer);
      rightPeekHideTimer = null;
    }
  });

  sidebarTocEl.addEventListener('mouseleave', () => {
    isPointerInsideRightPane = false;
    if (!state.tocOpen && sidebarTocEl.classList.contains('peek-open')) {
      scheduleRightPeekHide();
    }
  });

  workspaceEl?.addEventListener('mouseleave', () => {
    if (!state.sidebarOpen && sidebarLeftEl.classList.contains('peek-open')) {
      scheduleLeftPeekHide();
    }
    if (!state.tocOpen && sidebarTocEl.classList.contains('peek-open')) {
      scheduleRightPeekHide();
    }
  });

  searchInput.addEventListener('blur', () => {
    if (
      !state.sidebarOpen &&
      sidebarLeftEl.classList.contains('peek-open') &&
      !isPointerInsideLeftPane
    ) {
      scheduleLeftPeekHide();
    }
  });
}

function bindEvents(): void {
  initEdgeHoverPeek();

  btnToggleSidebar.addEventListener('click', () => {
    state.sidebarOpen = !state.sidebarOpen;
    syncSidebarVisibility();
  });

  btnCloseNav?.addEventListener('click', () => {
    state.sidebarOpen = false;
    syncSidebarVisibility();
  });

  btnCloseToc?.addEventListener('click', () => {
    state.tocOpen = false;
    closeRightPeek(true);
    try {
      localStorage.setItem(OUTLINE_OPEN_KEY, 'false');
    } catch {
      // Ignore storage errors
    }
    renderToc(state.currentToc);
  });

  btnOpenFolder.addEventListener('click', () => void pickAndOpenFolder());
  btnBookmarkFolder.addEventListener('click', () => void handleToggleRootBookmark());
  btnEmptyOpen.addEventListener('click', () => void pickAndOpenFolder());

  btnRawToggle.addEventListener('click', () => {
    state.isRawMode = !state.isRawMode;
    btnRawToggle.classList.toggle('active', state.isRawMode);
    persistSessionSnapshot();
    void renderCurrentDocument();
  });

  btnCopyMd.addEventListener('click', async () => {
    if (!state.rawSource) return;
    await navigator.clipboard.writeText(state.rawSource);
    flashButtonLabel(btnCopyMd, 'Copied!');
  });

  btnCopyPath.addEventListener('click', async () => {
    if (!state.selectedPath) return;
    const fullPath = state.rootHandle
      ? `${state.rootHandle.name}/${state.selectedPath}`
      : state.selectedPath;
    await navigator.clipboard.writeText(fullPath);
    flashButtonLabel(btnCopyPath, 'Copied!');
  });

  btnExportPdf.addEventListener('click', () => {
    openPdfExportModal({
      getTargetElement: () =>
        viewerContentEl.hidden
          ? null
          : viewerContentEl.querySelector<HTMLElement>('.chromex-md-body, .raw-pre'),
      getFileName: () => state.selectedPath ?? 'document',
    });
  });

  btnToggleToc.addEventListener('click', () => {
    state.tocOpen = !state.tocOpen;
    if (!state.tocOpen) {
      closeRightPeek(true);
    } else {
      closeRightPeek(false);
    }
    try {
      localStorage.setItem(OUTLINE_OPEN_KEY, String(state.tocOpen));
    } catch {
      // Ignore storage errors
    }
    renderToc(state.currentToc);
    updateTocScrollSpy();
  });

  btnOptions.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
      void chrome.runtime.openOptionsPage();
    } else {
      window.open('options.html', '_blank');
    }
  });

  searchInput.addEventListener('input', () => {
    state.searchQuery = searchInput.value;
    renderTree();
  });

  chkShowNonMd.addEventListener('change', async () => {
    state.settings.explorer.showNonMarkdownFiles = chkShowNonMd.checked;
    await saveSyncSettings({ explorer: state.settings.explorer });
    await reloadCurrentTree();
  });

  chkShowHidden.addEventListener('change', async () => {
    state.settings.explorer.showHiddenFolders = chkShowHidden.checked;
    await saveSyncSettings({ explorer: state.settings.explorer });
    await reloadCurrentTree();
  });

  mainViewerEl.addEventListener(
    'scroll',
    () => {
      updateTocScrollSpy();
      scheduleSessionSnapshotSave();
    },
    { passive: true }
  );

  treeContainerEl.addEventListener(
    'scroll',
    () => {
      scheduleSessionSnapshotSave();
    },
    { passive: true }
  );

  window.addEventListener('beforeunload', () => {
    persistSessionSnapshot();
  });

  window.addEventListener('pagehide', () => {
    persistSessionSnapshot();
  });

  window.addEventListener('unload', () => {
    assetResolver.revokeAll();
    if (autoreloadTimer !== null) clearInterval(autoreloadTimer);
    if (scrollSaveTimer !== null) clearTimeout(scrollSaveTimer);
  });

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(() => {
      void handleSettingsChange();
    });
  }
}

async function handleSettingsChange(): Promise<void> {
  state.settings = await loadSettings();
  applyUiTheme(state.settings.theme.uiTheme);
  chkShowNonMd.checked = state.settings.explorer.showNonMarkdownFiles;
  chkShowHidden.checked = state.settings.explorer.showHiddenFolders;
  updateStatusBar();
  if (state.selectedPath) {
    await renderCurrentDocument();
  }
}

function setBookmarksCollapsed(collapsed: boolean): void {
  bookmarksSectionEl.classList.toggle('collapsed', collapsed);
  btnToggleBookmarks.setAttribute('aria-expanded', String(!collapsed));
}

function initBookmarksCollapse(): void {
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(BOOKMARKS_COLLAPSED_KEY) === 'true';
  } catch {
    collapsed = false;
  }
  setBookmarksCollapsed(collapsed);

  btnToggleBookmarks.addEventListener('click', () => {
    const next = !bookmarksSectionEl.classList.contains('collapsed');
    setBookmarksCollapsed(next);
    try {
      localStorage.setItem(BOOKMARKS_COLLAPSED_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  });
}

function syncSidebarVisibility(): void {
  closeLeftPeek(!state.sidebarOpen);
  sidebarLeftEl.classList.toggle('collapsed', !state.sidebarOpen);
  btnToggleSidebar.classList.toggle('active', state.sidebarOpen);
}

async function pickAndOpenFolder(): Promise<void> {
  const picker = (window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;

  if (typeof picker !== 'function') {
    alert('Your browser does not support the File System Access API (showDirectoryPicker).');
    return;
  }

  try {
    const handle = await picker({ mode: 'read' });
    await loadRootFolder(handle);
  } catch (err) {
    if ((err as DOMException)?.name !== 'AbortError') {
      console.error('Failed to open folder:', err);
    }
  }
}

function collectExpandedPaths(nodes: TreeNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'directory' && node.expanded) {
      paths.push(node.path);
      if (node.children.length > 0) {
        paths.push(...collectExpandedPaths(node.children));
      }
    }
  }
  return paths;
}

function persistSessionSnapshot(): void {
  if (isRestoringSession || !state?.rootHandle) return;
  const snapshot: ExplorerSessionSnapshot = {
    rootName: state.rootHandle.name,
    selectedPath: state.selectedPath,
    expandedPaths: collectExpandedPaths(state.rootNodes),
    viewerScrollTop: mainViewerEl.scrollTop,
    treeScrollTop: treeContainerEl.scrollTop,
    isRawMode: state.isRawMode,
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function scheduleSessionSnapshotSave(): void {
  if (isRestoringSession || !state?.rootHandle) return;
  if (scrollSaveTimer !== null) clearTimeout(scrollSaveTimer);
  scrollSaveTimer = window.setTimeout(() => {
    persistSessionSnapshot();
  }, 200);
}

function loadSessionSnapshot(): ExplorerSessionSnapshot | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ExplorerSessionSnapshot;
  } catch {
    return null;
  }
}

async function restoreExpandedPaths(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const sorted = [...paths].sort((a, b) => a.split('/').length - b.split('/').length);
  for (const dirPath of sorted) {
    const segments = dirPath.split('/').filter(Boolean);
    let currentNodes = state.rootNodes;
    for (const seg of segments) {
      const match = currentNodes.find((n) => n.kind === 'directory' && n.name === seg);
      if (!match) break;
      match.expanded = true;
      if (!match.childrenLoaded) {
        match.children = await readDirectoryChildren(
          match.handle as FileSystemDirectoryHandle,
          match.path,
          {
            showNonMarkdownFiles: state.settings.explorer.showNonMarkdownFiles,
            showHiddenFolders: state.settings.explorer.showHiddenFolders,
            ignoredFolders: state.settings.explorer.ignoredFolders,
            pathMatchingRegex: getActivePathRegex(),
            parentHidden: match.isHidden,
          }
        );
        match.childrenLoaded = true;
      }
      currentNodes = match.children;
    }
  }
}

async function restoreFromRootHandle(
  handle: FileSystemDirectoryHandle,
  snapshot: ExplorerSessionSnapshot | null
): Promise<void> {
  isRestoringSession = true;
  try {
    state.rootHandle = handle;
    state.selectedPath = null;
    state.selectedFileHandle = null;
    state.rawSource = '';
    assetResolver.revokeAll();

    const sameRoot = snapshot?.rootName === handle.name;
    state.isRawMode = sameRoot ? Boolean(snapshot?.isRawMode) : false;
    btnRawToggle.classList.toggle('active', state.isRawMode);

    await Promise.all([
      renderBookmarkedFolders(),
      renderRecentFolders(),
      syncRootBookmarkButton(),
      reloadCurrentTree(),
    ]);

    if (sameRoot && snapshot) {
      await restoreExpandedPaths(snapshot.expandedPaths ?? []);
      renderTree();
      treeContainerEl.scrollTop = snapshot.treeScrollTop ?? 0;

      if (snapshot.selectedPath) {
        const fileHandle = await resolveFileHandleByPath(handle, snapshot.selectedPath);
        if (fileHandle) {
          await expandTreeToPath(snapshot.selectedPath);
          await openFile(fileHandle, snapshot.selectedPath, '', false, snapshot.viewerScrollTop);
          treeContainerEl.scrollTop = snapshot.treeScrollTop ?? 0;
          updateTocScrollSpy();
          return;
        }
      }
    }

    renderBreadcrumb();
    emptyStateEl.hidden = false;
    viewerContentEl.hidden = true;
    renderToc([]);
  } finally {
    isRestoringSession = false;
    persistSessionSnapshot();
  }
}

async function restoreLastSession(): Promise<void> {
  let lastHandle: FileSystemDirectoryHandle | null = null;
  try {
    lastHandle = await loadLastRootHandle();
  } catch {
    return;
  }
  if (!lastHandle) return;

  const snapshot = loadSessionSnapshot();
  const hasPermission = await hasDirectoryReadPermission(lastHandle);
  if (hasPermission) {
    await restoreFromRootHandle(lastHandle, snapshot);
    return;
  }

  // Browser restarted and revoked temporary session permission -> offer 1-click resume
  const existingResume = document.getElementById('btn-resume-session');
  existingResume?.remove();
  const resumeBtn = document.createElement('button');
  resumeBtn.id = 'btn-resume-session';
  resumeBtn.type = 'button';
  resumeBtn.className = 'btn';
  resumeBtn.style.marginLeft = '8px';
  resumeBtn.textContent = `Resume previous session: ${lastHandle.name}`;
  resumeBtn.addEventListener('click', async () => {
    const granted = await ensureDirectoryPermission(lastHandle);
    if (!granted) return;
    resumeBtn.remove();
    await restoreFromRootHandle(lastHandle, snapshot);
  });
  btnEmptyOpen.parentElement?.appendChild(resumeBtn);
}

async function loadRootFolder(handle: FileSystemDirectoryHandle): Promise<void> {
  const granted = await ensureDirectoryPermission(handle);
  if (!granted) return;

  await Promise.all([saveRecentFolder(handle), saveLastRootHandle(handle)]);

  state.rootHandle = handle;
  state.selectedPath = null;
  state.selectedFileHandle = null;
  state.rawSource = '';
  state.isRawMode = false;
  btnRawToggle.classList.remove('active');
  assetResolver.revokeAll();

  await Promise.all([
    renderBookmarkedFolders(),
    renderRecentFolders(),
    syncRootBookmarkButton(),
    reloadCurrentTree(),
  ]);
  renderBreadcrumb();
  emptyStateEl.hidden = false;
  viewerContentEl.hidden = true;
  renderToc([]);
  updateStatusBar();
  persistSessionSnapshot();
}

async function handleToggleRootBookmark(): Promise<void> {
  if (!state.rootHandle) return;
  await toggleBookmarkFolder(state.rootHandle);
  await refreshAllBookmarkStates();
}

async function refreshAllBookmarkStates(): Promise<void> {
  await Promise.all([renderBookmarkedFolders(), renderRecentFolders(), syncRootBookmarkButton()]);
  if (state.rootHandle) {
    renderTree();
  }
}

async function syncRootBookmarkButton(): Promise<void> {
  if (!state.rootHandle) {
    btnBookmarkFolder.disabled = true;
    btnBookmarkFolder.classList.remove('bookmarked');
    btnBookmarkFolder.textContent = '☆';
    btnBookmarkFolder.title = 'Bookmark current folder';
    return;
  }

  btnBookmarkFolder.disabled = false;
  const match = await findBookmarkByHandle(state.rootHandle);
  const isBookmarked = Boolean(match);
  btnBookmarkFolder.classList.toggle('bookmarked', isBookmarked);
  btnBookmarkFolder.textContent = isBookmarked ? '★' : '☆';
  btnBookmarkFolder.title = isBookmarked
    ? 'Remove bookmark for current folder'
    : 'Bookmark current folder';
}

async function syncHandleStarButton(
  btn: HTMLButtonElement,
  handle: FileSystemDirectoryHandle
): Promise<void> {
  let isBookmarked = false;
  for (const bm of state.bookmarks) {
    try {
      if (await bm.handle.isSameEntry(handle)) {
        isBookmarked = true;
        break;
      }
    } catch {
      // Ignore stale handle comparison errors
    }
  }
  btn.classList.toggle('bookmarked', isBookmarked);
  btn.textContent = isBookmarked ? '★' : '☆';
  btn.title = isBookmarked ? 'Remove bookmark for this folder' : 'Bookmark this folder';
}

async function renderBookmarkedFolders(): Promise<void> {
  try {
    state.bookmarks = await listBookmarkedFolders();
  } catch {
    state.bookmarks = [];
  }

  bookmarksListEl.innerHTML = '';
  if (state.bookmarks.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tree-empty-hint';
    empty.textContent = 'No bookmarked folders yet';
    bookmarksListEl.appendChild(empty);
    return;
  }

  for (const item of state.bookmarks) {
    const row = document.createElement('div');
    row.className = 'bookmark-item';
    row.title = item.label ?? item.name;

    const label = document.createElement('span');
    label.className = 'bookmark-item-name';
    label.innerHTML = createFolderIconHtml();
    const bmNameSpan = document.createElement('span');
    bmNameSpan.className = 'recent-item-text';
    bmNameSpan.textContent = item.label ?? item.name;
    label.appendChild(bmNameSpan);
    label.addEventListener('click', () => void loadRootFolder(item.handle));

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'recent-remove';
    del.textContent = '✕';
    del.title = 'Remove bookmark';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await removeBookmarkedFolder(item.id);
      await refreshAllBookmarkStates();
    });

    row.append(label, del);
    bookmarksListEl.appendChild(row);
  }
}

async function reloadCurrentTree(): Promise<void> {
  if (!state.rootHandle) return;
  const rootName = state.rootHandle.name;
  const rootHidden =
    rootName.startsWith('.') ||
    state.settings.explorer.ignoredFolders.some(
      (folder) => folder.toLowerCase() === rootName.toLowerCase()
    );
  state.rootNodes = await readDirectoryChildren(state.rootHandle, '', {
    showNonMarkdownFiles: state.settings.explorer.showNonMarkdownFiles,
    showHiddenFolders: state.settings.explorer.showHiddenFolders,
    ignoredFolders: state.settings.explorer.ignoredFolders,
    pathMatchingRegex: getActivePathRegex(),
    parentHidden: rootHidden,
  });
  renderTree();
}

async function renderRecentFolders(): Promise<void> {
  let items: RecentFolderRecord[] = [];
  try {
    items = await listRecentFolders();
  } catch {
    items = [];
  }

  recentListEl.innerHTML = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tree-empty-hint';
    empty.textContent = 'No recent folders yet';
    recentListEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'recent-item';
    row.title = item.name;

    const label = document.createElement('span');
    label.className = 'recent-item-name';
    label.innerHTML = createFolderIconHtml();
    const nameSpan = document.createElement('span');
    nameSpan.className = 'recent-item-text';
    nameSpan.textContent = item.name;
    label.appendChild(nameSpan);
    label.addEventListener('click', () => void loadRootFolder(item.handle));

    const actions = document.createElement('span');
    actions.className = 'item-actions';

    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'tree-bookmark-btn';
    star.textContent = '☆';
    void syncHandleStarButton(star, item.handle);
    star.addEventListener('click', async (e) => {
      e.stopPropagation();
      await toggleBookmarkFolder(item.handle);
      await refreshAllBookmarkStates();
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'recent-remove';
    del.textContent = '✕';
    del.title = 'Remove from recent folders';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await removeRecentFolder(item.id);
      await renderRecentFolders();
    });

    actions.append(star, del);
    row.append(label, actions);
    recentListEl.appendChild(row);
  }
}

function renderTree(): void {
  treeContainerEl.innerHTML = '';
  if (!state.rootHandle) {
    const hint = document.createElement('div');
    hint.className = 'tree-empty-hint';
    hint.textContent = 'Click "Open Folder" to browse a directory tree.';
    treeContainerEl.appendChild(hint);
    return;
  }

  const visibleNodes = filterTreeNodes(state.rootNodes, state.searchQuery);
  if (visibleNodes.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'tree-empty-hint';
    hint.textContent = state.searchQuery
      ? 'No files or folders match your search.'
      : 'Empty folder.';
    treeContainerEl.appendChild(hint);
    return;
  }

  renderTreeNodes(visibleNodes, 0);
}

function renderTreeNodes(nodes: TreeNode[], depth: number, parentHidden = false): void {
  for (const node of nodes) {
    const isNodeHidden = parentHidden || node.isHidden;
    const row = document.createElement('div');
    row.className = 'tree-row';
    if (node.kind === 'file' && !node.isMarkdown) row.classList.add('non-md');
    if (isNodeHidden) row.classList.add('hidden-entry');
    if (state.selectedPath === node.path) row.classList.add('selected');
    row.style.paddingLeft = `${8 + depth * 14}px`;
    row.title = node.path;

    const chevron = document.createElement('span');
    chevron.className = 'tree-chevron';
    chevron.textContent =
      node.kind === 'directory' ? (node.expanded ? '▾' : '▸') : '';

    const icon = document.createElement('span');
    icon.className = 'tree-icon';
    if (node.kind === 'directory') {
      icon.innerHTML = createFolderIconHtml(isNodeHidden);
    } else {
      icon.innerHTML = createFileIconHtml(isNodeHidden);
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'tree-name';
    nameEl.textContent = node.name;

    row.append(chevron, icon, nameEl);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tree-copy-btn';
    copyBtn.textContent = '⎘';
    copyBtn.title = 'Copy path';
    copyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const fullPath = state.rootHandle
        ? `${state.rootHandle.name}/${node.path}`
        : node.path;
      await navigator.clipboard.writeText(fullPath);
      copyBtn.textContent = '✓';
      setTimeout(() => {
        copyBtn.textContent = '⎘';
      }, 1200);
    });
    row.appendChild(copyBtn);

    if (node.kind === 'directory') {
      const dirHandle = node.handle as FileSystemDirectoryHandle;
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'tree-bookmark-btn';
      star.textContent = '☆';
      void syncHandleStarButton(star, dirHandle);
      star.addEventListener('click', async (e) => {
        e.stopPropagation();
        const label = state.rootHandle ? `${state.rootHandle.name}/${node.path}` : node.path;
        await toggleBookmarkFolder(dirHandle, label);
        await refreshAllBookmarkStates();
      });
      row.appendChild(star);
    }

    if (node.kind === 'file' && node.isMarkdown) {
      const badge = document.createElement('span');
      badge.className = 'tree-badge';
      badge.textContent = 'MD';
      row.appendChild(badge);
    }

    row.addEventListener('click', () => void handleNodeClick(node));
    treeContainerEl.appendChild(row);

    if (node.kind === 'directory' && node.expanded) {
      if (node.children.length === 0) {
        const emptyHint = document.createElement('div');
        emptyHint.className = 'tree-empty-hint';
        emptyHint.style.paddingLeft = `${26 + (depth + 1) * 14}px`;
        emptyHint.textContent = state.settings.explorer.showNonMarkdownFiles
          ? 'Empty folder'
          : 'No Markdown files (enable "Show non-markdown files" to view other files)';
        treeContainerEl.appendChild(emptyHint);
      } else {
        renderTreeNodes(node.children, depth + 1, isNodeHidden);
      }
    }
  }
}

async function handleNodeClick(node: TreeNode): Promise<void> {
  if (node.kind === 'directory') {
    node.expanded = !node.expanded;
    if (node.expanded && !node.childrenLoaded) {
      node.children = await readDirectoryChildren(
        node.handle as FileSystemDirectoryHandle,
        node.path,
        {
          showNonMarkdownFiles: state.settings.explorer.showNonMarkdownFiles,
          showHiddenFolders: state.settings.explorer.showHiddenFolders,
          ignoredFolders: state.settings.explorer.ignoredFolders,
          pathMatchingRegex: getActivePathRegex(),
          parentHidden: node.isHidden,
        }
      );
      node.childrenLoaded = true;
    }
    renderTree();
    persistSessionSnapshot();
    return;
  }

  await openFile(node.handle as FileSystemFileHandle, node.path);
  if (isSidepanel || window.innerWidth <= 900) {
    state.sidebarOpen = false;
    syncSidebarVisibility();
  }
}

async function openFile(
  fileHandle: FileSystemFileHandle,
  path: string,
  hash = '',
  preserveScroll = false,
  explicitScrollTop?: number
): Promise<void> {
  const prevScrollTop = mainViewerEl.scrollTop;
  const file = await fileHandle.getFile();
  const text = await file.text();

  state.selectedPath = path;
  state.selectedFileHandle = fileHandle;
  state.rawSource = text;
  state.lastModified = file.lastModified;
  state.lastSize = file.size;

  renderTree();
  renderBreadcrumb();
  const targetScroll =
    typeof explicitScrollTop === 'number'
      ? explicitScrollTop
      : preserveScroll
        ? prevScrollTop
        : 0;
  await renderCurrentDocument(targetScroll);
  persistSessionSnapshot();

  if (hash) {
    const target = viewerContentEl.querySelector<HTMLElement>(
      `[id="${CSS.escape(decodeURIComponent(hash))}"]`
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function openMarkdownByRelativePath(relativePath: string, hash: string): Promise<void> {
  if (!state.rootHandle) return;
  const normalized = normalizeRelativePath('', relativePath);
  const handle = await resolveFileHandleByPath(state.rootHandle, normalized);
  if (!handle) {
    alert(`File not found: ${normalized}`);
    return;
  }
  await expandTreeToPath(normalized);
  await openFile(handle, normalized, hash);
}

async function expandTreeToPath(targetPath: string): Promise<void> {
  const parts = targetPath.split('/').filter(Boolean);
  let currentNodes = state.rootNodes;
  for (let i = 0; i < parts.length - 1; i++) {
    const dirNode = currentNodes.find((n) => n.kind === 'directory' && n.name === parts[i]);
    if (!dirNode) break;
    dirNode.expanded = true;
    if (!dirNode.childrenLoaded) {
      dirNode.children = await readDirectoryChildren(
        dirNode.handle as FileSystemDirectoryHandle,
        dirNode.path,
        {
          showNonMarkdownFiles: state.settings.explorer.showNonMarkdownFiles,
          showHiddenFolders: state.settings.explorer.showHiddenFolders,
          ignoredFolders: state.settings.explorer.ignoredFolders,
          pathMatchingRegex: getActivePathRegex(),
          parentHidden: dirNode.isHidden,
        }
      );
      dirNode.childrenLoaded = true;
    }
    currentNodes = dirNode.children;
  }
}

async function renderCurrentDocument(restoreScrollTop?: number): Promise<void> {
  if (!state.selectedPath) return;

  assetResolver.revokeAll();
  emptyStateEl.hidden = true;
  viewerContentEl.hidden = false;

  const isMarkdown = state.selectedPath
    ? new RegExp(getActivePathRegex(), 'i').test(state.selectedPath)
    : false;

  if (state.isRawMode || !isMarkdown) {
    viewerContentEl.innerHTML = '';
    const pre = document.createElement('pre');
    pre.className = 'raw-pre';
    pre.textContent = state.rawSource;
    viewerContentEl.appendChild(pre);
    renderToc([]);
  } else {
    const result = compileMarkdown(state.rawSource, state.settings);
    const body = document.createElement('article');
    body.className = 'chromex-md-body';
    body.setAttribute('data-md-theme', state.settings.theme.contentTheme);
    body.setAttribute('data-md-width', state.settings.theme.contentWidth);
    body.innerHTML = result.html;

    viewerContentEl.innerHTML = '';
    viewerContentEl.appendChild(body);

    attachCodeCopyButtons(body);

    if (state.rootHandle && state.selectedPath) {
      await assetResolver.resolveImages(body, state.rootHandle, state.selectedPath);
      assetResolver.bindLinks(
        body,
        state.selectedPath,
        getActivePathRegex(),
        openMarkdownByRelativePath
      );
    }

    if (result.hasMermaid && state.settings.content.mermaid) {
      await renderMermaidBlocks(body, isDarkContentTheme(state.settings.theme.contentTheme));
    }

    if (result.hasPlantUml && state.settings.content.plantuml) {
      await renderPlantUmlBlocks(body, state.settings.content.plantumlServer);
    }

    renderToc(result.toc);
  }

  if (typeof restoreScrollTop === 'number') {
    mainViewerEl.scrollTop = restoreScrollTop;
  }
  updateStatusBar();
}

function renderBreadcrumb(): void {
  breadcrumbEl.innerHTML = '';
  if (!state.rootHandle) {
    breadcrumbEl.textContent = 'No folder selected';
    return;
  }

  const rootPart = document.createElement('span');
  rootPart.className = 'breadcrumb-part';
  rootPart.textContent = state.rootHandle.name;
  rootPart.addEventListener('click', () => {
    state.sidebarOpen = true;
    syncSidebarVisibility();
  });
  breadcrumbEl.appendChild(rootPart);

  if (!state.selectedPath) return;
  const parts = state.selectedPath.split('/').filter(Boolean);
  parts.forEach((part, idx) => {
    const sep = document.createElement('span');
    sep.textContent = '/';
    breadcrumbEl.appendChild(sep);

    const span = document.createElement('span');
    span.className = 'breadcrumb-part';
    if (idx === parts.length - 1) span.classList.add('current');
    span.textContent = part;
    breadcrumbEl.appendChild(span);
  });
}

function renderToc(items: TocItem[]): void {
  state.currentToc = items;
  tocListEl.innerHTML = '';
  const tocFeatureEnabled = state.settings.content.toc && !isSidepanel;
  const shouldShow = state.tocOpen && tocFeatureEnabled;
  sidebarTocEl.classList.toggle('toc-disabled', !tocFeatureEnabled);
  sidebarTocEl.classList.toggle('hidden', !shouldShow);
  btnToggleToc.classList.toggle('active', state.tocOpen);
  if (state.tocOpen || !tocFeatureEnabled) {
    closeRightPeek(false);
  }

  if (!tocFeatureEnabled) return;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tree-empty-hint';
    empty.textContent = 'No headings found';
    tocListEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const a = document.createElement('a');
    a.className = 'toc-item';
    a.href = `#${item.id}`;
    a.dataset.tocId = item.id;
    a.style.paddingLeft = `${6 + (item.level - 1) * 12}px`;
    a.textContent = item.text;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const target = viewerContentEl.querySelector<HTMLElement>(`[id="${CSS.escape(item.id)}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    tocListEl.appendChild(a);
  }
}

function updateTocScrollSpy(): void {
  if (
    sidebarTocEl.classList.contains('toc-disabled') ||
    (sidebarTocEl.classList.contains('hidden') && !sidebarTocEl.classList.contains('peek-open'))
  ) {
    return;
  }
  const headings = Array.from(
    viewerContentEl.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id]')
  );
  if (headings.length === 0) return;

  let currentId = headings[0].id;
  const threshold = mainViewerEl.getBoundingClientRect().top + 80;
  for (const h of headings) {
    if (h.getBoundingClientRect().top <= threshold) {
      currentId = h.id;
    } else {
      break;
    }
  }

  for (const el of tocListEl.querySelectorAll<HTMLElement>('.toc-item')) {
    el.classList.toggle('active', el.dataset.tocId === currentId);
  }
}

function startAutoreloadLoop(): void {
  autoreloadTimer = window.setInterval(async () => {
    if (
      !state.settings.content.autoreload ||
      !state.selectedFileHandle ||
      !state.selectedPath ||
      document.visibilityState !== 'visible'
    ) {
      return;
    }
    try {
      const file = await state.selectedFileHandle.getFile();
      if (file.lastModified !== state.lastModified || file.size !== state.lastSize) {
        await openFile(state.selectedFileHandle, state.selectedPath, '', true);
      }
    } catch {
      // File may have been moved or temporarily locked during save
    }
  }, 1500);
}

void init();

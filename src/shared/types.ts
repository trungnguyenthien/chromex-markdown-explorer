export type ContentTheme =
  | 'GITHUB'
  | 'GITHUB-DARK'
  | 'SOLARIZED-LIGHT'
  | 'SOLARIZED-DARK'
  | 'VSCODE-LIGHT'
  | 'VSCODE-DARK'
  | 'MINIMAL'
  | 'NOTION-LIGHT'
  | 'PAPER-SEPIA'
  | 'CATPPUCCIN-LATTE'
  | 'GRUVBOX-LIGHT'
  | 'ONE-LIGHT'
  | 'DRACULA'
  | 'NORD-DARK'
  | 'ONE-DARK'
  | 'TOKYO-NIGHT'
  | 'CATPPUCCIN-MOCHA';

export type ContentWidth = 'SMALL' | 'MEDIUM' | 'LARGE' | 'FULL';
export type ExtensionIconVariant = 'DEFAULT' | 'DARK' | 'LIGHT';
export type UiThemeMode = 'LIGHT' | 'DARK' | 'AUTO';
export type CompilerEngine = 'MARKDOWN-IT';

export interface ThemeSettings {
  contentTheme: ContentTheme;
  contentWidth: ContentWidth;
  extensionIcon: ExtensionIconVariant;
  uiTheme: UiThemeMode;
}

export interface CompilerOptions {
  abbr: boolean;
  attrs: boolean;
  breaks: boolean;
  cjk: boolean;
  deflist: boolean;
  footnote: boolean;
  html: boolean;
  ins: boolean;
  linkify: boolean;
  mark: boolean;
  sub: boolean;
  sup: boolean;
  tasklists: boolean;
  typographer: boolean;
}

export interface CompilerSettings {
  engine: CompilerEngine;
  options: CompilerOptions;
}

export interface ContentSettings {
  autoreload: boolean;
  emoji: boolean;
  mathjax: boolean;
  mermaid: boolean;
  plantuml: boolean;
  plantumlServer: string;
  syntax: boolean;
  toc: boolean;
}

export interface OriginRule {
  enabled: boolean;
  contentTypeDetection: boolean;
  contentTypes: string[];
  pathMatchingEnabled: boolean;
  pathMatchingRegex: string;
}

export interface ExplorerSettings {
  showNonMarkdownFiles: boolean;
  showHiddenFolders: boolean;
  ignoredFolders: string[];
  defaultSort: 'name-asc';
}

export interface AppSettings {
  theme: ThemeSettings;
  compiler: CompilerSettings;
  content: ContentSettings;
  origins: Record<string, OriginRule>;
  explorer: ExplorerSettings;
}

export interface TocItem {
  id: string;
  level: number;
  text: string;
}

export interface CompiledResult {
  html: string;
  toc: TocItem[];
  hasMermaid: boolean;
  hasPlantUml: boolean;
}

export interface TreeNode {
  name: string;
  path: string;
  kind: 'directory' | 'file';
  isMarkdown: boolean;
  isHidden: boolean;
  handle: FileSystemDirectoryHandle | FileSystemFileHandle;
  childrenLoaded: boolean;
  expanded: boolean;
  children: TreeNode[];
}

export interface RecentFolderRecord {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  lastOpened: number;
}

export interface BookmarkedFolderRecord {
  id: string;
  name: string;
  label?: string;
  handle: FileSystemDirectoryHandle;
  createdAt: number;
}

export interface ExplorerSessionSnapshot {
  rootName: string;
  selectedPath: string | null;
  expandedPaths: string[];
  viewerScrollTop: number;
  treeScrollTop: number;
  isRawMode: boolean;
  updatedAt: number;
}

export interface TabViewerState {
  isMarkdownPage: boolean;
  isDirectoryListing: boolean;
  isRaw: boolean;
  url: string;
}

export type RuntimeMessage =
  | { type: 'OPEN_EXPLORER' }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'OPEN_EXTENSIONS_PAGE' }
  | { type: 'GET_TAB_STATE' }
  | { type: 'TOGGLE_RAW' };

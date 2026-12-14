import type {
  AppSettings,
  CompilerSettings,
  ContentSettings,
  ExplorerSettings,
  OriginRule,
  ThemeSettings,
  UiThemeMode,
} from './types';

export const DEFAULT_PATH_REGEX =
  '\\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\\?.*)?$';

export const DEFAULT_CONTENT_TYPES = [
  'text/markdown',
  'text/x-markdown',
  'text/plain',
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: {
    contentTheme: 'GITHUB',
    contentWidth: 'SMALL',
    extensionIcon: 'DEFAULT',
    uiTheme: 'LIGHT',
  },
  compiler: {
    engine: 'MARKDOWN-IT',
    options: {
      abbr: true,
      attrs: true,
      breaks: false,
      cjk: false,
      deflist: false,
      footnote: false,
      html: false,
      ins: false,
      linkify: true,
      mark: false,
      sub: false,
      sup: false,
      tasklists: true,
      typographer: false,
    },
  },
  content: {
    autoreload: true,
    emoji: true,
    mathjax: true,
    mermaid: true,
    plantuml: true,
    plantumlServer: 'https://www.plantuml.com/plantuml',
    syntax: true,
    toc: true,
  },
  origins: {
    'file://': {
      enabled: true,
      contentTypeDetection: true,
      contentTypes: [...DEFAULT_CONTENT_TYPES],
      pathMatchingEnabled: true,
      pathMatchingRegex: DEFAULT_PATH_REGEX,
    },
  },
  explorer: {
    showNonMarkdownFiles: false,
    showHiddenFolders: false,
    ignoredFolders: ['.git', 'node_modules', '.DS_Store', 'dist', 'build'],
    defaultSort: 'name-asc',
  },
};

export function createOriginRule(overrides?: Partial<OriginRule>): OriginRule {
  return {
    enabled: true,
    contentTypeDetection: true,
    contentTypes: [...DEFAULT_CONTENT_TYPES],
    pathMatchingEnabled: true,
    pathMatchingRegex: DEFAULT_PATH_REGEX,
    ...overrides,
  };
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.storage?.sync && chrome.storage?.local);
}

export function cloneDefaults(): AppSettings {
  return structuredClone(DEFAULT_SETTINGS);
}

export async function loadSettings(): Promise<AppSettings> {
  const defaults = cloneDefaults();
  if (!hasChromeStorage()) {
    return defaults;
  }

  const [syncData, localData] = await Promise.all([
    chrome.storage.sync.get(['theme', 'compiler', 'content', 'explorer']),
    chrome.storage.local.get(['origins']),
  ]);

  const theme: ThemeSettings = {
    ...defaults.theme,
    ...(syncData.theme as Partial<ThemeSettings> | undefined),
  };

  const syncCompiler = syncData.compiler as Partial<CompilerSettings> | undefined;
  const compiler: CompilerSettings = {
    engine: syncCompiler?.engine ?? defaults.compiler.engine,
    options: {
      ...defaults.compiler.options,
      ...(syncCompiler?.options ?? {}),
    },
  };

  const content: ContentSettings = {
    ...defaults.content,
    ...(syncData.content as Partial<ContentSettings> | undefined),
  };

  const explorer: ExplorerSettings = {
    ...defaults.explorer,
    ...(syncData.explorer as Partial<ExplorerSettings> | undefined),
  };

  const storedOrigins = localData.origins as Record<string, Partial<OriginRule>> | undefined;
  const origins: Record<string, OriginRule> = {};
  if (storedOrigins && typeof storedOrigins === 'object') {
    for (const [key, value] of Object.entries(storedOrigins)) {
      origins[key] = createOriginRule(value);
    }
  }
  if (!origins['file://']) {
    origins['file://'] = createOriginRule();
  }

  return { theme, compiler, content, origins, explorer };
}

export async function saveSyncSettings(
  partial: Partial<Pick<AppSettings, 'theme' | 'compiler' | 'content' | 'explorer'>>
): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.sync.set(partial);
}

export async function saveOrigins(origins: Record<string, OriginRule>): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.set({ origins });
}

export function isMarkdownPath(pathOrName: string, regexStr: string = DEFAULT_PATH_REGEX): boolean {
  const source = regexStr.trim() || DEFAULT_PATH_REGEX;
  try {
    const regex = new RegExp(source, 'i');
    return regex.test(pathOrName);
  } catch {
    const fallback = new RegExp(DEFAULT_PATH_REGEX, 'i');
    return fallback.test(pathOrName);
  }
}

export function normalizeOriginPattern(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed === '*://*/*' || trimmed === '*://*' || trimmed === '<all_urls>') {
    return '*://*/*';
  }
  if (trimmed === 'file://' || trimmed === 'file:///*') {
    return 'file://';
  }

  // Handle wildcard scheme like *://example.com or *://*.github.com/foo
  const wildcardScheme = trimmed.match(/^(\*):\/\/([^/]+)(\/.*)?$/);
  if (wildcardScheme) {
    return `${wildcardScheme[1]}://${wildcardScheme[2]}/*`;
  }

  // Standard URL or host without scheme
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'file:') {
      return 'file://';
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}/*`;
  } catch {
    return null;
  }
}

function originPatternToRegex(pattern: string): RegExp | null {
  if (pattern === 'file://') {
    return /^file:\/\/\//i;
  }
  if (pattern === '*://*/*' || pattern === '<all_urls>') {
    return /^https?:\/\/.+/i;
  }
  const match = pattern.match(/^(\*|https?):\/\/([^/]+)\/(.*)$/i);
  if (!match) return null;

  const [, scheme, host, path] = match;
  const schemePart = scheme === '*' ? 'https?' : escapeRegex(scheme);
  const hostPart = host.startsWith('*.')
    ? `(?:[^/]+\\.)?${escapeRegex(host.slice(2))}`
    : escapeRegex(host);
  const pathPart = path.split('*').map(escapeRegex).join('.*');
  return new RegExp(`^${schemePart}:\\/\\/${hostPart}\\/${pathPart}$`, 'i');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchOriginRule(
  url: string,
  origins: Record<string, OriginRule>
): { pattern: string; rule: OriginRule } | null {
  if (!url) return null;

  if (url.startsWith('file:///')) {
    const fileRule = origins['file://'];
    return fileRule && fileRule.enabled ? { pattern: 'file://', rule: fileRule } : null;
  }

  const entries = Object.entries(origins).filter(([pattern, rule]) => {
    return pattern !== 'file://' && rule.enabled;
  });

  // Prefer specific rules over catch-all *://*/*
  entries.sort(([a], [b]) => {
    if (a === '*://*/*') return 1;
    if (b === '*://*/*') return -1;
    return b.length - a.length;
  });

  for (const [pattern, rule] of entries) {
    const regex = originPatternToRegex(pattern);
    if (regex && regex.test(url)) {
      return { pattern, rule };
    }
  }
  return null;
}

export function shouldRenderDocument(params: {
  url: string;
  contentType: string;
  isRawTextDocument: boolean;
  rule: OriginRule;
}): boolean {
  const { url, contentType, isRawTextDocument, rule } = params;
  if (!rule.enabled || !isRawTextDocument) {
    return false;
  }

  const normalizedType = contentType.split(';')[0].trim().toLowerCase();
  const pathMatches =
    rule.pathMatchingEnabled && isMarkdownPath(url, rule.pathMatchingRegex);

  if (normalizedType === 'text/markdown' || normalizedType === 'text/x-markdown') {
    return rule.contentTypeDetection || pathMatches;
  }

  if (normalizedType === 'text/plain' || normalizedType === '') {
    // Plain text documents still require path matching when enabled, or explicit plain detection
    if (rule.pathMatchingEnabled) {
      return pathMatches;
    }
    return rule.contentTypeDetection && rule.contentTypes.includes('text/plain');
  }

  return pathMatches;
}

const DARK_CONTENT_THEMES: ReadonlySet<string> = new Set([
  'GITHUB-DARK',
  'SOLARIZED-DARK',
  'VSCODE-DARK',
  'DRACULA',
  'NORD-DARK',
  'ONE-DARK',
  'TOKYO-NIGHT',
  'CATPPUCCIN-MOCHA',
]);

export function isDarkContentTheme(theme: string): boolean {
  return DARK_CONTENT_THEMES.has(theme) || theme.endsWith('-DARK');
}

export function applyUiTheme(mode: UiThemeMode, root: HTMLElement = document.documentElement): void {
  let effective: 'light' | 'dark' = 'light';
  if (mode === 'DARK') {
    effective = 'dark';
  } else if (mode === 'AUTO') {
    const prefersDark =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    effective = prefersDark ? 'dark' : 'light';
  }
  root.setAttribute('data-ui-theme', effective);
}

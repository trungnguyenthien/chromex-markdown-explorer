import { DEFAULT_PATH_REGEX, isMarkdownPath } from '../shared/settings';
import type { TreeNode } from '../shared/types';

export interface ReadTreeOptions {
  showNonMarkdownFiles: boolean;
  showHiddenFolders: boolean;
  ignoredFolders: string[];
  pathMatchingRegex?: string;
  parentHidden?: boolean;
}

export interface DirectoryEntryLike {
  kind: 'file' | 'directory';
  name: string;
}

export interface DirectoryHandleLike {
  name: string;
  entries(): AsyncIterable<[string, DirectoryEntryLike]>;
  getDirectoryHandle?(name: string): Promise<DirectoryHandleLike>;
  getFileHandle?(name: string): Promise<FileSystemFileHandle>;
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export async function readDirectoryChildren(
  dirHandle: DirectoryHandleLike,
  parentPath: string,
  options: ReadTreeOptions
): Promise<TreeNode[]> {
  const ignoredSet = new Set(options.ignoredFolders.map((f) => f.toLowerCase()));
  const regex = options.pathMatchingRegex ?? DEFAULT_PATH_REGEX;
  const nodes: TreeNode[] = [];

  for await (const [entryName, handle] of dirHandle.entries()) {
    const name = handle.name || entryName;
    const entryHidden = name.startsWith('.');
    const childPath = parentPath ? `${parentPath}/${name}` : name;

    if (handle.kind === 'directory') {
      const isIgnored = ignoredSet.has(name.toLowerCase());
      if (!options.showHiddenFolders && (entryHidden || isIgnored)) {
        continue;
      }

      // CRITICAL RULE: Always include every subdirectory regardless of whether
      // it directly contains Markdown files, so users can navigate deeper.
      nodes.push({
        name,
        path: childPath,
        kind: 'directory',
        isMarkdown: false,
        isHidden: Boolean(options.parentHidden || entryHidden || isIgnored),
        handle: handle as unknown as FileSystemDirectoryHandle,
        childrenLoaded: false,
        expanded: false,
        children: [],
      });
    } else {
      if (!options.showHiddenFolders && entryHidden) {
        continue;
      }
      const isMd = isMarkdownPath(name, regex);
      if (!isMd && !options.showNonMarkdownFiles) {
        continue;
      }

      nodes.push({
        name,
        path: childPath,
        kind: 'file',
        isMarkdown: isMd,
        isHidden: Boolean(options.parentHidden || entryHidden),
        handle: handle as unknown as FileSystemFileHandle,
        childrenLoaded: true,
        expanded: false,
        children: [],
      });
    }
  }

  nodes.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1;
    }
    return naturalCollator.compare(a.name, b.name);
  });

  return nodes;
}

export function normalizeRelativePath(baseFilePath: string, href: string): string {
  const cleanHref = href.split('#')[0].split('?')[0];
  const baseParts = baseFilePath.split('/').slice(0, -1).filter(Boolean);
  const targetParts = cleanHref.startsWith('/')
    ? []
    : baseParts;

  for (const segment of cleanHref.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (targetParts.length > 0) targetParts.pop();
    } else {
      targetParts.push(decodeURIComponentSafe(segment));
    }
  }
  return targetParts.join('/');
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function resolveFileHandleByPath(
  rootHandle: FileSystemDirectoryHandle,
  relativePath: string
): Promise<FileSystemFileHandle | null> {
  const segments = relativePath.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  let currentDir = rootHandle;
  for (let i = 0; i < segments.length - 1; i++) {
    try {
      currentDir = await currentDir.getDirectoryHandle(segments[i]);
    } catch {
      return null;
    }
  }

  try {
    return await currentDir.getFileHandle(segments[segments.length - 1]);
  } catch {
    return null;
  }
}

export function filterTreeNodes(nodes: TreeNode[], query: string): TreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const result: TreeNode[] = [];
  for (const node of nodes) {
    const selfMatches = node.name.toLowerCase().includes(q);
    if (node.kind === 'directory') {
      const filteredChildren = filterTreeNodes(node.children, q);
      if (selfMatches || filteredChildren.length > 0) {
        result.push({
          ...node,
          expanded: filteredChildren.length > 0 ? true : node.expanded,
          children: filteredChildren.length > 0 ? filteredChildren : node.children,
        });
      }
    } else if (selfMatches) {
      result.push(node);
    }
  }
  return result;
}

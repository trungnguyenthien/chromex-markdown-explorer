import { describe, expect, it } from 'vitest';
import {
  filterTreeNodes,
  normalizeRelativePath,
  readDirectoryChildren,
  type DirectoryEntryLike,
  type DirectoryHandleLike,
} from '../src/explorer/file-tree';
import type { TreeNode } from '../src/shared/types';

function makeMockDir(
  name: string,
  entriesList: Array<DirectoryHandleLike | { kind: 'file'; name: string }>
): DirectoryHandleLike {
  return {
    name,
    async *entries(): AsyncIterable<[string, DirectoryEntryLike]> {
      for (const item of entriesList) {
        if ('entries' in item) {
          yield [item.name, { kind: 'directory', name: item.name, entries: item.entries } as unknown as DirectoryEntryLike];
        } else {
          yield [item.name, item];
        }
      }
    },
  };
}

describe('file-tree directory navigation rules', () => {
  it('TC-01: keeps subdirectories visible even when parent folder has zero markdown files', async () => {
    const deepDir = makeMockDir('C', [{ kind: 'file', name: 'notes.md' }]);
    const midDir = makeMockDir('B', [deepDir]);
    const rootDir = makeMockDir('A', [
      midDir,
      { kind: 'file', name: 'cover.png' },
    ]);

    const level1 = await readDirectoryChildren(rootDir, '', {
      showNonMarkdownFiles: false,
      showHiddenFolders: false,
      ignoredFolders: ['.git', 'node_modules'],
    });

    // Folder B has no direct .md files, yet MUST still be returned
    expect(level1).toHaveLength(1);
    expect(level1[0].kind).toBe('directory');
    expect(level1[0].name).toBe('B');

    const level2 = await readDirectoryChildren(
      level1[0].handle as unknown as DirectoryHandleLike,
      level1[0].path,
      {
        showNonMarkdownFiles: false,
        showHiddenFolders: false,
        ignoredFolders: ['.git', 'node_modules'],
      }
    );

    expect(level2).toHaveLength(1);
    expect(level2[0].name).toBe('C');

    const level3 = await readDirectoryChildren(
      level2[0].handle as unknown as DirectoryHandleLike,
      level2[0].path,
      {
        showNonMarkdownFiles: false,
        showHiddenFolders: false,
        ignoredFolders: ['.git', 'node_modules'],
      }
    );

    expect(level3).toHaveLength(1);
    expect(level3[0].kind).toBe('file');
    expect(level3[0].name).toBe('notes.md');
    expect(level3[0].isMarkdown).toBe(true);
  });

  it('TC-02: displays empty folders and toggles non-markdown files cleanly', async () => {
    const emptySub = makeMockDir('empty-dir', []);
    const assetsSub = makeMockDir('assets', [{ kind: 'file', name: 'diagram.png' }]);
    const root = makeMockDir('vault', [
      emptySub,
      assetsSub,
      { kind: 'file', name: 'readme.md' },
      { kind: 'file', name: 'data.json' },
    ]);

    const hiddenNonMd = await readDirectoryChildren(root, '', {
      showNonMarkdownFiles: false,
      showHiddenFolders: false,
      ignoredFolders: ['.git'],
    });

    expect(hiddenNonMd.map((n) => n.name)).toEqual(['assets', 'empty-dir', 'readme.md']);

    const withNonMd = await readDirectoryChildren(root, '', {
      showNonMarkdownFiles: true,
      showHiddenFolders: false,
      ignoredFolders: ['.git'],
    });

    expect(withNonMd.map((n) => n.name)).toEqual([
      'assets',
      'empty-dir',
      'data.json',
      'readme.md',
    ]);
  });

  it('filters tree nodes while preserving parent folders of matched descendants', () => {
    const tree: TreeNode[] = [
      {
        name: 'docs',
        path: 'docs',
        kind: 'directory',
        isMarkdown: false,
        isHidden: false,
        handle: {} as FileSystemDirectoryHandle,
        childrenLoaded: true,
        expanded: false,
        children: [
          {
            name: 'architecture.md',
            path: 'docs/architecture.md',
            kind: 'file',
            isMarkdown: true,
            isHidden: false,
            handle: {} as FileSystemFileHandle,
            childrenLoaded: true,
            expanded: false,
            children: [],
          },
        ],
      },
    ];

    const filtered = filterTreeNodes(tree, 'arch');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].name).toBe('docs');
    expect(filtered[0].expanded).toBe(true);
    expect(filtered[0].children[0].name).toBe('architecture.md');
  });

  it('normalizes relative markdown and image paths accurately', () => {
    expect(normalizeRelativePath('docs/guide/intro.md', '../assets/pic.png')).toBe(
      'docs/assets/pic.png'
    );
    expect(normalizeRelativePath('docs/intro.md', './sub/chap2.md#part-1')).toBe(
      'docs/sub/chap2.md'
    );
  });

  it('propagates isHidden to all child directories and files inside a hidden folder', async () => {
    const nestedDir = makeMockDir('docs', [{ kind: 'file', name: 'readme.md' }]);
    const hiddenRoot = makeMockDir('.agents', [
      nestedDir,
      { kind: 'file', name: 'guide.md' },
    ]);

    const children = await readDirectoryChildren(hiddenRoot, '.agents', {
      showNonMarkdownFiles: false,
      showHiddenFolders: true,
      ignoredFolders: ['.git'],
      parentHidden: true,
    });

    expect(children.map((n) => n.name)).toEqual(['docs', 'guide.md']);
    expect(children.every((n) => n.isHidden)).toBe(true);
  });
});

import { isMarkdownPath } from '../shared/settings';
import { normalizeRelativePath, resolveFileHandleByPath } from './file-tree';

export class AssetResolver {
  private activeBlobUrls = new Set<string>();

  revokeAll(): void {
    for (const url of this.activeBlobUrls) {
      URL.revokeObjectURL(url);
    }
    this.activeBlobUrls.clear();
  }

  async resolveImages(
    container: HTMLElement,
    rootHandle: FileSystemDirectoryHandle,
    currentFilePath: string
  ): Promise<void> {
    const images = Array.from(container.querySelectorAll<HTMLImageElement>('img[src]'));
    for (const img of images) {
      const rawSrc = img.getAttribute('src') ?? '';
      if (
        !rawSrc ||
        /^(https?:|data:|blob:|chrome-extension:)/i.test(rawSrc)
      ) {
        continue;
      }

      const resolvedPath = normalizeRelativePath(currentFilePath, rawSrc);
      const fileHandle = await resolveFileHandleByPath(rootHandle, resolvedPath);
      if (!fileHandle) continue;

      try {
        const file = await fileHandle.getFile();
        const blobUrl = URL.createObjectURL(file);
        this.activeBlobUrls.add(blobUrl);
        img.src = blobUrl;
      } catch {
        // Leave broken image alt visible
      }
    }
  }

  bindLinks(
    container: HTMLElement,
    currentFilePath: string,
    pathRegex: string,
    onOpenMarkdown: (relativePath: string, hash: string) => Promise<void>
  ): void {
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      if (!href) continue;

      if (href.startsWith('#')) {
        link.addEventListener('click', (e) => {
          e.preventDefault();
          const targetId = decodeURIComponent(href.slice(1));
          const el = container.querySelector<HTMLElement>(`[id="${CSS.escape(targetId)}"]`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        continue;
      }

      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        continue;
      }

      const hashIdx = href.indexOf('#');
      const hash = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';
      const targetPath = normalizeRelativePath(currentFilePath, href);

      if (isMarkdownPath(targetPath, pathRegex)) {
        link.addEventListener('click', (e) => {
          e.preventDefault();
          void onOpenMarkdown(targetPath, hash);
        });
      }
    }
  }
}

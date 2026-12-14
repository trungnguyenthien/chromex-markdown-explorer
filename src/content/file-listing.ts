import bookFileIconUrl from '../shared/assets/book-file-icon.png?inline';
import folderIconUrl from '../shared/assets/folder-icon.png?inline';
import hiddenFileIconUrl from '../shared/assets/hidden-file-icon.png?inline';
import hiddenFolderIconUrl from '../shared/assets/hidden-folder-icon.png?inline';
import { isMarkdownPath } from '../shared/settings';

export interface ListingEntry {
  name: string;
  href: string;
  isDir: boolean;
  isMarkdown: boolean;
  sizeText: string;
  dateText: string;
}

export function isChromeFileListingPage(doc: Document = document): boolean {
  if (doc.location?.protocol !== 'file:') return false;
  if (doc.querySelector('#tbody') || doc.querySelector('table#table')) return true;
  return /^Index of /i.test(doc.title);
}

function parseChromeListingEntries(
  doc: Document,
  pathRegex: string
): { parentHref: string | null; entries: ListingEntry[] } {
  const entries: ListingEntry[] = [];
  let parentHref: string | null = null;

  const rows = Array.from(doc.querySelectorAll<HTMLTableRowElement>('#tbody tr, tbody tr'));
  for (const row of rows) {
    const link = row.querySelector<HTMLAnchorElement>('a[href]');
    if (!link) continue;

    const href = link.getAttribute('href') ?? '';
    const rawName = (link.textContent ?? '').trim();

    if (rawName === '..' || rawName === '../' || link.id === 'parentDirLink') {
      parentHref = link.href;
      continue;
    }

    const isDir = rawName.endsWith('/') || href.endsWith('/') || link.classList.contains('dir');
    const cleanName = isDir ? rawName.replace(/\/$/, '') : rawName;
    const cells = Array.from(row.querySelectorAll('td'));
    const sizeText = (cells[1]?.textContent ?? '').trim();
    const dateText = (cells[2]?.textContent ?? '').trim();

    entries.push({
      name: cleanName,
      href: link.href,
      isDir,
      isMarkdown: !isDir && isMarkdownPath(cleanName, pathRegex),
      sizeText,
      dateText,
    });
  }

  // Fallback: collect links if table rows weren't structured normally
  if (entries.length === 0) {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const rawName = (link.textContent ?? '').trim();
      if (!rawName || href.startsWith('javascript:')) continue;
      if (rawName === '..' || rawName === '../') {
        parentHref = link.href;
        continue;
      }
      const isDir = rawName.endsWith('/') || href.endsWith('/');
      const cleanName = isDir ? rawName.replace(/\/$/, '') : rawName;
      entries.push({
        name: cleanName,
        href: link.href,
        isDir,
        isMarkdown: !isDir && isMarkdownPath(cleanName, pathRegex),
        sizeText: '',
        dateText: '',
      });
    }
  }

  // Sort directories first, then natural alphabetical
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return collator.compare(a.name, b.name);
  });

  return { parentHref, entries };
}

export function enhanceFileListing(
  pathRegex: string,
  showNonMdInitial: boolean
): void {
  const { parentHref, entries } = parseChromeListingEntries(document, pathRegex);

  let showNonMd = showNonMdInitial;
  let query = '';

  const currentPath = decodeURIComponent(location.pathname);
  const insideHiddenDir = currentPath.split('/').some((seg) => seg.startsWith('.'));

  document.body.innerHTML = '';
  document.body.className = 'chromex-listing-body';

  const container = document.createElement('div');
  container.className = 'chromex-listing-container';

  // Header
  const header = document.createElement('header');
  header.className = 'chromex-listing-header';

  const titleWrap = document.createElement('div');
  const title = document.createElement('h1');
  title.className = 'chromex-listing-title';
  title.textContent = `📁 ${currentPath}`;

  const subtitle = document.createElement('div');
  subtitle.className = 'chromex-listing-sub';
  subtitle.textContent =
    'ChromeX Markdown Explorer — Always displays all subdirectories for deeper navigation';

  titleWrap.append(title, subtitle);

  const actions = document.createElement('div');
  actions.className = 'chromex-listing-actions';

  const btnExplorer = document.createElement('button');
  btnExplorer.type = 'button';
  btnExplorer.className = 'chromex-btn chromex-btn-primary';
  btnExplorer.textContent = 'Open Explorer Workspace';
  btnExplorer.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_EXPLORER' });
  });

  const btnOptions = document.createElement('button');
  btnOptions.type = 'button';
  btnOptions.className = 'chromex-btn';
  btnOptions.textContent = 'Settings';
  btnOptions.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
  });

  actions.append(btnExplorer, btnOptions);
  header.append(titleWrap, actions);

  // Filter Bar
  const toolbar = document.createElement('div');
  toolbar.className = 'chromex-listing-toolbar';

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'chromex-listing-search';
  searchInput.placeholder = 'Filter folders or files...';

  const chkLabel = document.createElement('label');
  chkLabel.className = 'chromex-listing-toggle';
  const chkNonMd = document.createElement('input');
  chkNonMd.type = 'checkbox';
  chkNonMd.checked = showNonMd;
  const chkText = document.createElement('span');
  chkText.textContent = 'Show non-markdown files';
  chkLabel.append(chkNonMd, chkText);

  toolbar.append(searchInput, chkLabel);

  const listEl = document.createElement('div');
  listEl.className = 'chromex-listing-table';

  const renderRows = () => {
    listEl.innerHTML = '';

    if (parentHref) {
      const parentRow = document.createElement('a');
      parentRow.className = 'chromex-listing-row dir';
      parentRow.href = parentHref;
      parentRow.innerHTML = '<span class="icon">⬆️</span><span class="name">.. (Parent Directory)</span>';
      listEl.appendChild(parentRow);
    }

    const q = query.trim().toLowerCase();
    const filtered = entries.filter((entry) => {
      if (q && !entry.name.toLowerCase().includes(q)) return false;
      // Always keep directories visible even when non-markdown files are hidden
      if (entry.isDir) return true;
      return entry.isMarkdown || showNonMd;
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'chromex-listing-empty';
      empty.textContent = 'No folders or files match the current filter.';
      listEl.appendChild(empty);
      return;
    }

    for (const entry of filtered) {
      const row = document.createElement('a');
      row.className = `chromex-listing-row ${entry.isDir ? 'dir' : entry.isMarkdown ? 'md' : 'other'}`;
      row.href = entry.href;

      const isHidden = insideHiddenDir || entry.name.startsWith('.');
      const iconSrc = entry.isDir
        ? isHidden
          ? hiddenFolderIconUrl
          : folderIconUrl
        : isHidden
          ? hiddenFileIconUrl
          : bookFileIconUrl;
      const hiddenClass = isHidden ? ' hidden-icon-img' : '';

      const icon = document.createElement('span');
      icon.className = 'icon';
      icon.innerHTML = `<img class="chromex-listing-icon-img${hiddenClass}" src="${iconSrc}" alt="" aria-hidden="true" />`;

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = entry.isDir ? `${entry.name}/` : entry.name;

      row.append(icon, name);

      if (entry.isMarkdown) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = 'MD';
        row.appendChild(badge);
      }

      if (entry.sizeText) {
        const size = document.createElement('span');
        size.className = 'meta';
        size.textContent = entry.sizeText;
        row.appendChild(size);
      }

      if (entry.dateText) {
        const date = document.createElement('span');
        date.className = 'meta';
        date.textContent = entry.dateText;
        row.appendChild(date);
      }

      listEl.appendChild(row);
    }
  };

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    renderRows();
  });

  chkNonMd.addEventListener('change', () => {
    showNonMd = chkNonMd.checked;
    renderRows();
  });

  container.append(header, toolbar, listEl);
  document.body.appendChild(container);
  renderRows();
}

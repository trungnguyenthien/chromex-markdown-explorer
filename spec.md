# ChromeX Markdown Explorer — Product & Technical Specification

> **Phiên bản:** 1.0.0  
> **Nền tảng:** Chrome Extension (Manifest V3)  
> **Mục tiêu:** Trình duyệt thư mục và đọc file Markdown trực tiếp trên Chrome, hỗ trợ điều hướng mọi cấp thư mục con ngay cả khi thư mục hiện tại không chứa file Markdown.

---

## 1. Tổng quan sản phẩm (Product Overview)

**ChromeX Markdown Explorer** là một Chrome Extension (Manifest V3) kết hợp hai nhu cầu cốt lõi trong một công cụ duy nhất:
1. **Duyệt cấu trúc thư mục cục bộ (Directory Explorer)** mượt mà, luôn giữ nguyên cây thư mục con để người dùng đi sâu vào bất kỳ nhánh nào.
2. **Đọc và render Markdown chất lượng cao** cho cả file cục bộ (`file://` hoặc thư mục được cấp quyền qua File System Access API) lẫn nội dung Markdown trên web (Site Access).

### 1.1. Hai chế độ hoạt động song song

| Chế độ | Cơ chế truy cập | Trường hợp sử dụng chính |
| :--- | :--- | :--- |
| **1. Explorer Workspace Mode** *(Extension App / Side Panel)* | Dùng **File System Access API** (`window.showDirectoryPicker()`) + lưu `FileSystemDirectoryHandle` vào **IndexedDB** | Mở cả một dự án / vault ghi chú nhiều thư mục con; chuyển file nhanh bằng Sidebar; xem tài liệu mà không cần cấu hình cờ phức tạp. |
| **2. Direct Browser Mode** *(`file://` & Site Access)* | Content Script / Scripting injection dựa trên quy tắc **File Access** và **Site Access** | Mở trực tiếp một URL `file:///.../README.md`, `file:///path/to/folder/` hoặc các đường dẫn raw Markdown trên web (`https://.../*.md`, `*://*/*`). |

---

## 2. Quy tắc duyệt thư mục & lọc file (Core Directory & File Rules)

Đây là quy tắc nghiệp vụ cốt lõi (Bắt buộc tuân thủ ở cả **Explorer Workspace** và **Direct Browser Mode**):

1. **Luôn hiển thị đầy đủ cấu trúc thư mục con (Mandatory Directory Visibility):**
   - Nếu một thư mục **không chứa trực tiếp** bất kỳ file Markdown nào (hoặc là **thư mục trống**), hệ thống **VẪN PHẢI hiển thị** thư mục đó và toàn bộ cấu trúc thư mục con bên trong để người dùng có thể bấm mở rộng (expand) hoặc truy cập (access) vào các tầng sâu hơn.
   - Không được ẩn/cắt bỏ một thư mục chỉ vì không phát hiện file `.md` ở cấp hiện tại hoặc cấp con.
   - *(Tùy chọn phụ)* Có thể hiển thị badge trạng thái hoặc icon mờ nhẹ để phân biệt thư mục có chứa file Markdown trực tiếp vs thư mục điều hướng/trống, nhưng **luôn cho phép click mở**.

2. **Nhận diện & Mở file Markdown:**
   - Mọi file khớp với cấu hình **Path Matching RegExp** (mặc định: `\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\?.*)?$`, case-insensitive) hoặc khớp **Content Type Detection** (ở chế độ HTTP/tab) được đánh dấu là file Markdown hợp lệ.
   - Khi người dùng click vào file Markdown:
     - Trong **Explorer Workspace**: đọc nội dung UTF-8, biên dịch sang HTML và hiển thị ngay tại Main Viewer (hoặc mở tab mới nếu chọn `Open in Tab`).
     - Trong **Direct Browser Mode (`file://` listing)**: mở tab hoặc điều hướng trực tiếp tới file và tự động render thành trang Markdown.

3. **Xử lý file không phải Markdown (Non-Markdown Files):**
   - Trong **Explorer Workspace**: mặc định **ẩn** các file không phải Markdown để cây thư mục gọn gàng tập trung vào tài liệu, nhưng giữ lại **toàn bộ thư mục con**. Cung cấp nút toggle nhanh **`Show non-markdown files`** trên thanh công cụ Sidebar (khi bật lên, các file khác vẫn hiển thị dạng read-only/disabled hoặc xem raw text tùy loại, không phá vỡ cây thư mục).
   - Trong **`file://` Directory Listing**: luôn hiển thị đầy đủ thư mục con và file, trong đó phân biệt trực quan giữa thư mục, file Markdown (có badge `MD` / icon nổi bật) và các file khác.

4. **Hiệu năng duyệt cây (Lazy Loading & Ignored Directories):**
   - **Lazy-loading:** Chỉ đọc danh sách entries của một thư mục khi người dùng mở rộng (expand) hoặc điều hướng vào thư mục đó, giúp mở được cả các repo/ổ đĩa lớn mà không treo UI.
   - **Ignored Directories:** Hỗ trợ danh sách thư mục bỏ qua mặc định có thể chỉnh sửa trong cấu hình (mặc định: `.git`, `node_modules`, `.DS_Store`, `dist`, `build`, `.next`), kèm tùy chọn bật/tắt `Show hidden / ignored folders`.
   - **Sắp xếp (Sorting):** Thư mục luôn xếp trước file; bên trong mỗi nhóm sắp xếp theo thứ tự tự nhiên (natural alphabetical sort, không phân biệt hoa thường).

---

## 3. Đặc tả chức năng (Functional Specifications)

### 3.1. Markdown Explorer Workspace (`explorer.html` & Side Panel)

Giao diện làm việc chính được tổ chức theo bố cục **3 cột responsive**:

- **Sidebar trái — File & Folder Explorer:**
  - Nút **`Open Folder`** (gọi `showDirectoryPicker()`).
  - Khu vực **`Recent Folders`**: danh sách các thư mục đã mở trước đó (lấy handle từ IndexedDB; tự kiểm tra/xin lại quyền `queryPermission` / `requestPermission` nếu Chrome yêu cầu sau khi khởi động lại).
  - Ô **Quick Filter / Search**: lọc theo tên file hoặc tên thư mục trên cây đã tải; khi lọc vẫn giữ chuỗi thư mục cha dẫn tới kết quả khớp.
  - Cây thư mục (**File Tree**):
    - Expand/Collapse từng thư mục (lazy-load cấp con).
    - Nút toggle **`Show non-markdown files`** và **`Show hidden folders`**.
    - Highlight file đang mở, hỗ trợ phím mũi tên lên/xuống/trái/phải để điều hướng nhanh.

- **Main Viewer — Vùng đọc Markdown:**
  - **Header & Breadcrumb:** Hiển thị đường dẫn phân cấp từ thư mục gốc tới file đang xem (click vào tên thư mục trên breadcrumb để jump/focus lại trong cây).
  - **Viewer Toolbar:**
    - Chuyển đổi chế độ **Rendered** / **Raw Source**.
    - Nút **Copy Markdown** / **Copy HTML**.
    - Nút **Open in New Tab** (mở file hiện tại trên tab trình duyệt riêng hoặc viewer standalone).
    - Nút **Print / Export PDF** (`window.print()` với `@media print` CSS sạch, ẩn sidebar).
  - **Xử lý liên kết & tài nguyên nội bộ (Relative Links & Media):**
    - **Relative Markdown Links** (VD: `[Xem chi tiết](./sub/guide.md#section)` hoặc `../README.md`): tự động resolve đường dẫn tương đối dựa trên `FileSystemDirectoryHandle` gốc, mở file đích ngay trong Explorer và cuộn tới `#anchor` tương ứng.
    - **Relative Images / Assets** (VD: `![diagram](./assets/arch.png)`): tự động đọc file ảnh từ thư mục local qua `FileSystemFileHandle.getFile()`, tạo `URL.createObjectURL(file)` để hiển thị. Quản lý vòng đời chặt chẽ bằng cách gọi `URL.revokeObjectURL()` cho toàn bộ blob URL cũ mỗi khi chuyển file hoặc đóng tab.
  - **Auto-reload:** Khi bật `autoreload`, định kỳ kiểm tra `file.lastModified` và `file.size` của file đang mở (VD: mỗi 1000ms khi tab đang active/visible) và re-render giữ nguyên vị trí cuộn nếu file thay đổi trên đĩa.

- **Sidebar phải — Table of Contents (TOC):**
  - Tự động trích xuất từ các heading (`h1`–`h6`) khi bật tính năng `toc`.
  - Hỗ trợ **ScrollSpy** (highlight mục đang đọc) và click để cuộn mượt tới heading tương ứng. Có nút thu gọn/mở rộng để tối đa hóa không gian đọc.

### 3.2. Theme & Giao diện (bám sát cấu hình mẫu)

Trong màn hình **Options → Theme**, cung cấp 4 tùy chọn chính:

| Mục cấu hình | Mô tả | Giá trị hỗ trợ |
| :--- | :--- | :--- |
| **Content Theme** | Bộ CSS chủ đề cho nội dung Markdown đã render | `GITHUB` *(mặc định)*, `GITHUB-DARK`, `SOLARIZED-LIGHT`, `SOLARIZED-DARK`, `VSCODE-LIGHT`, `VSCODE-DARK`, `MINIMAL` |
| **Content Width** | Độ rộng tối đa của cột văn bản trong Viewer | `SMALL` (~720px), `MEDIUM` (~920px), `LARGE` (~1140px), `FULL` (100%) |
| **Extension Icon** | Biến thể icon extension trên thanh công cụ Chrome | `DEFAULT`, `DARK`, `LIGHT` |
| **Popup & Options Page** | Giao diện sáng/tối cho Popup, Options và Explorer UI | `LIGHT` *(mặc định)*, `DARK`, `AUTO` (theo `prefers-color-scheme`) |

### 3.3. Markdown Compiler (bám sát cấu hình mẫu)

Trong màn hình **Options → Compiler**:
- **Engine Selector Dropdown:** Mặc định **`MARKDOWN-IT`** (kiến trúc adapter cho phép mở rộng thêm engine khác về sau nếu cần).
- **Danh sách Toggle Options (có thanh cuộn dọc):**
  - `abbr` — Hỗ trợ định nghĩa từ viết tắt (`*[HTML]: ...`).
  - `attrs` — Hỗ trợ gán class/id/attribute bằng cú pháp `{.class #id}`.
  - `breaks` — Chuyển dấu xuống dòng đơn `\n` thành `<br>`.
  - `cjk` — Tối ưu ngắt dòng/khoảng trắng cho văn bản CJK.
  - `deflist` — Hỗ trợ danh sách định nghĩa (`dl`, `dt`, `dd`).
  - `footnote` — Hỗ trợ chú thích cuối trang (`[^1]`).
  - `html` — Cho phép render thẻ HTML thô trong Markdown *(qua bước sanitize DOMPurify)*.
  - `ins` — Hỗ trợ gạch chân chèn (`++text++` → `<ins>`).
  - `linkify` — Tự động chuyển URL thuần thành thẻ liên kết.
  - `mark` — Hỗ trợ tô sáng (`==text==` → `<mark>`).
  - `sub` / `sup` — Hỗ trợ chỉ số dưới (`H~2~O`) và chỉ số trên (`x^2^`).
  - `tasklists` — Hỗ trợ checkbox danh sách việc cần làm (`- [ ]`, `- [x]`).
  - `typographer` — Thay thế dấu ngoặc kép thông minh, dấu gạch ngang dài (`--`, `---`).

### 3.4. Content Features (bám sát cấu hình mẫu)

Trong màn hình **Options → Content**, cung cấp các toggle bật/tắt độc lập:
- `autoreload`: Tự động tải lại nội dung khi file nguồn thay đổi.
- `emoji`: Chuyển shortcode `:rocket:` thành ký tự emoji chuẩn.
- `mathjax`: Render công thức toán học LaTeX inline (`$...$`) và block (`$$...$$`). *(Bundled local, không tải script từ CDN ngoài).*
- `mermaid`: Render biểu đồ từ code block ` ```mermaid ... ``` ` (flowchart, sequence, class, state, gantt, erDiagram...).
- `syntax`: Tô màu cú pháp (syntax highlighting) cho fenced code blocks theo theme sáng/tối hiện tại, kèm nút `Copy` trên mỗi code block.
- `toc`: Sinh mục lục tự động (Table of Contents) cho tài liệu.

### 3.5. File Access & Site Access (bám sát cấu hình mẫu)

Giao diện thiết kế dạng các card có viền trái phân biệt trạng thái (xanh/xám cho rule đang kích hoạt, vàng cho vùng nhập mới):

#### A. File Access (`file://`)
- **Kiểm tra quyền hệ thống:** Dùng `chrome.extension.isAllowedFileSchemeAccess()` để kiểm tra extension đã được bật quyền truy cập URL tệp hay chưa. Nếu chưa bật, hiển thị banner cảnh báo kèm nút mở nhanh `chrome://extensions/?id=<extension_id>` và hướng dẫn bật **"Allow access to file URLs"**.
- **Cấu hình trên card `file://`:**
  - Toggle **`Content Type Detection`**: `text/markdown, text/x-markdown, text/plain`
  - Toggle + Input **`Path Matching RegExp`**: mặc định `\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\?.*)?$`
- **Nâng cấp `file://` Directory Listing:**
  - Khi người dùng mở một URL thư mục cục bộ (VD: `file:///Users/name/Documents/`), Content Script nhận diện trang directory listing mặc định của Chrome (`<script>addRow(...)</script>` / bảng `#tbody`), nâng cấp giao diện thành danh sách thư mục/file hiện đại:
    - Luôn hiển thị đầy đủ mọi thư mục con (kể cả thư mục không có file `.md`) để click đi tiếp vào trong.
    - Nổi bật các file khớp `Path Matching RegExp` để bấm mở và render Markdown ngay.
    - Cung cấp thanh breadcrumb điều hướng lên thư mục cha và nút **"Open in Explorer Workspace"** để mở bằng chế độ 3 cột.

#### B. Site Access
- **Thanh thêm mới:** Input placeholder `Copy/paste URL address here` + nút **`ADD`**.
  - Hỗ trợ nhập origin/match pattern (VD: `https://raw.githubusercontent.com/*`, `https://docs.example.com/*`, `*://*/*`).
  - Khi bấm `ADD`, gọi `chrome.permissions.request({ origins: [...] })` để xin cấp quyền runtime hợp lệ theo Manifest V3, sau đó lưu vào danh sách origins.
- **Danh sách Site Rules đã thêm:**
  - Mỗi origin hiển thị thành một card riêng (VD: `*://*/*`), có nút **`REMOVE`** (gọi `chrome.permissions.remove()` và xóa khỏi storage).
  - Mỗi card có 2 bộ toggle độc lập giống `file://`:
    - Toggle **`Content Type Detection`**: `text/markdown, text/x-markdown, text/plain`
    - Toggle + Input **`Path Matching RegExp`**: biểu thức mặc định hoặc tùy chỉnh riêng cho origin đó.

### 3.6. Popup & Options Page

- **Popup (`popup.html`):**
  - Nút chính: **`Open Markdown Explorer`** (mở `explorer.html` toàn trang) và **`Open Side Panel`** (gọi `chrome.sidePanel.open()`).
  - Trạng thái tab hiện tại: nếu tab đang mở là file Markdown hoặc `file://` folder, cho phép chuyển nhanh **Rendered / Raw**, bật/tắt **Auto-reload**, đổi nhanh **Content Theme** / **Content Width**.
  - Liên kết nhanh tới **Options / Settings**.
- **Options Page (`options.html`):**
  - Tổ chức gọn theo 2 nhóm chính tương ứng với 2 màn hình tham khảo:
    1. **Appearance & Compiler:** `Theme`, `Compiler`, `Content`.
    2. **Access & Rules:** `File Access` (`file://`), `Site Access` (Add/Remove origins), cùng mục **Explorer Preferences** (danh sách thư mục bỏ qua, trạng thái mặc định `Show non-markdown files`, xóa lịch sử Recent Folders).

---

## 4. Kiến trúc kỹ thuật (Technical Architecture — Manifest V3)

### 4.1. Tech Stack đề xuất

- **Ngôn ngữ:** TypeScript (strict mode).
- **Build Tool:** Vite (multi-entry build cho MV3: Service Worker, Content Script, Explorer, Side Panel, Popup, Options) hoặc `@crxjs/vite-plugin`.
- **Rendering & Plugins (100% Offline Bundle — không gọi CDN ngoài):**
  - Parser: `markdown-it` + các plugin chính thức (`markdown-it-abbr`, `markdown-it-attrs`, `markdown-it-deflist`, `markdown-it-footnote`, `markdown-it-ins`, `markdown-it-mark`, `markdown-it-sub`, `markdown-it-sup`, `markdown-it-task-lists`, `markdown-it-emoji`).
  - Sanitization: `dompurify` (bắt buộc để ngăn XSS, đặc biệt khi bật `html: true` hoặc mở file không rõ nguồn gốc).
  - Syntax Highlighting: `highlight.js` hoặc `prismjs` (bundle các ngôn ngữ phổ biến + theme sáng/tối).
  - Diagrams: `mermaid` (bundle local, chỉ khởi tạo lazy khi phát hiện block `mermaid` và bật toggle `mermaid`).
  - Math: `mathjax-full` hoặc `katex` (bundle local kèm font/CSS nội bộ, hỗ trợ tốt trong MV3 CSP).
  - UI Layer: Vanilla TypeScript + Web Components / Lightweight Reactive DOM hoặc Preact/React (giữ bundle gọn nhẹ, khởi động tức thì).

### 4.2. Cấu trúc thư mục mã nguồn dự kiến

```text
chromex-markdown-explorer/
├── manifest.json                 # Manifest V3 config
├── package.json
├── tsconfig.json
├── vite.config.ts
├── spec.md
├── icons/                        # Các kích thước bắt buộc: 16, 48, 128 (+ biến thể dark/light)
├── src/
│   ├── background/
│   │   └── service-worker.ts     # Quản lý permissions, tab listeners, dynamic scripting, icon theme
│   ├── content/
│   │   ├── detector.ts           # Kiểm tra content-type & RegExp trên tab
│   │   ├── markdown-viewer.ts    # Render Markdown trực tiếp trên tab file:// hoặc web
│   │   └── file-listing.ts       # Nâng cấp trang chrome file:// directory listing
│   ├── explorer/
│   │   ├── explorer.html         # Workspace toàn trang
│   │   ├── sidepanel.html        # Chế độ Side Panel gọn
│   │   ├── file-tree.ts          # File System Access API + lazy-loading + giữ toàn bộ thư mục con
│   │   ├── handle-store.ts       # IndexedDB lưu Recent FileSystemDirectoryHandle
│   │   ├── asset-resolver.ts     # Resolve relative .md links & Blob URL cho ảnh local
│   │   └── viewer-pane.ts        # Render Markdown, TOC ScrollSpy, autoreload, toolbar
│   ├── options/
│   │   ├── options.html          # Trang cài đặt (Theme, Compiler, Content, File & Site Access)
│   │   └── options.ts
│   ├── popup/
│   │   ├── popup.html            # Quick actions & mở Explorer / Side Panel
│   │   └── popup.ts
│   └── shared/
│       ├── compiler.ts           # Wrapper markdown-it + plugins + DOMPurify + TOC extractor
│       ├── settings.ts           # Default config, validation, chrome.storage sync/local helpers
│       ├── themes/               # CSS cho GITHUB, GITHUB-DARK, SOLARIZED, v.v.
│       └── types.ts              # TypeScript interfaces
└── tests/                        # Unit & integration tests
```

### 4.3. Quyền Manifest V3 (Permissions)

- `"permissions"`:
  - `"storage"`: Lưu cấu hình người dùng.
  - `"tabs"`: Đọc `tab.url` để khớp `Path Matching RegExp` và quản lý reload/raw view.
  - `"scripting"`: Tiêm content script động cho các origin được người dùng cấp quyền trong **Site Access**.
  - `"sidePanel"`: Hỗ trợ mở Explorer ở chế độ Side Panel cạnh trình duyệt.
- `"optional_host_permissions"`:
  - `["<all_urls>"]`: Chỉ yêu cầu quyền trên từng domain/pattern khi người dùng chủ động bấm **`ADD`** trong Site Access (đảm bảo nguyên tắc tối thiểu quyền khi publish Chrome Web Store).
- `"side_panel"`:
  - `{ "default_path": "src/explorer/sidepanel.html" }` (kết hợp trigger mở rõ ràng qua nút trong Popup hoặc `chrome.sidePanel`).

### 4.4. Lưu trữ dữ liệu (Storage Architecture)

1. **`chrome.storage.sync`:** Lưu cấu hình đồng bộ nhẹ (`theme`, `compiler`, `content`, `explorer` preferences).
2. **`chrome.storage.local`:** Lưu danh sách `origins` (`file://` và Site Access rules với RegExp riêng) và trạng thái runtime.
3. **`IndexedDB` (`chromex-md-db`):** Lưu các `FileSystemDirectoryHandle` của **Recent Folders** (vì `FileSystemDirectoryHandle` có thể serialize qua structured clone trong IndexedDB nhưng không lưu được trong `chrome.storage`).

### 4.5. Ràng buộc bảo mật & Content Security Policy (CSP) của MV3

- **Không dùng `eval()`, `new Function()`, hoặc inline `<script>`** trong các trang extension (`explorer.html`, `options.html`, `popup.html`, `sidepanel.html`).
- Toàn bộ thư viện (`markdown-it`, `mermaid`, `mathjax`/`katex`, `highlight.js`, `dompurify`) và font chữ phải được **bundle cục bộ** trong gói extension, tuyệt đối không load từ CDN ngoài để tuân thủ MV3 CSP (`script-src 'self'`).
- Mọi HTML đầu ra từ `markdown-it` (đặc biệt khi bật tùy chọn `html: true`) phải đi qua **DOMPurify** để loại bỏ `<script>`, `onerror=`, `javascript:` URLs và các vector XSS.
- **Quản lý bộ nhớ Blob URL:** Mọi ảnh cục bộ được tạo qua `URL.createObjectURL()` phải được theo dõi trong một tập hợp (`Set<string>`) và thu hồi (`URL.revokeObjectURL()`) ngay khi chuyển file hoặc đóng trang.
- **Sử dụng `async/await`** thống nhất cho mọi Chrome API và `chrome.runtime.onMessage` (trả về `true` trong wrapper async khi dùng `sendResponse`).

---

## 5. Schema dữ liệu cấu hình (Settings Data Model)

```json
{
  "theme": {
    "contentTheme": "GITHUB",
    "contentWidth": "SMALL",
    "extensionIcon": "DEFAULT",
    "uiTheme": "LIGHT"
  },
  "compiler": {
    "engine": "MARKDOWN-IT",
    "options": {
      "abbr": true,
      "attrs": true,
      "breaks": false,
      "cjk": false,
      "deflist": false,
      "footnote": false,
      "html": false,
      "ins": false,
      "linkify": true,
      "mark": false,
      "sub": false,
      "sup": false,
      "tasklists": true,
      "typographer": false
    }
  },
  "content": {
    "autoreload": true,
    "emoji": true,
    "mathjax": true,
    "mermaid": true,
    "syntax": true,
    "toc": true
  },
  "origins": {
    "file://": {
      "enabled": true,
      "contentTypeDetection": true,
      "contentTypes": ["text/markdown", "text/x-markdown", "text/plain"],
      "pathMatchingEnabled": true,
      "pathMatchingRegex": "\\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\\?.*)?$"
    },
    "*://*/*": {
      "enabled": true,
      "contentTypeDetection": true,
      "contentTypes": ["text/markdown", "text/x-markdown", "text/plain"],
      "pathMatchingEnabled": true,
      "pathMatchingRegex": "\\.(?:markdown|mdown|mkdn|md|mkd|mdwn|mdtxt|mdtext|text)(?:#.*|\\?.*)?$"
    }
  },
  "explorer": {
    "showNonMarkdownFiles": false,
    "showHiddenFolders": false,
    "ignoredFolders": [".git", "node_modules", ".DS_Store", "dist", "build"],
    "defaultSort": "name-asc"
  }
}
```

---

## 6. Lộ trình triển khai (Implementation Roadmap)

- **Phase 1 — Project Scaffold & Core Markdown Compiler:**
  - Khởi tạo TypeScript + Vite multi-entry build cho Manifest V3 (`manifest.json`, icons, `service-worker.ts`).
  - Xây dựng `shared/compiler.ts` (tích hợp `markdown-it` + toàn bộ plugin toggles + `DOMPurify` + `highlight.js` + bộ trích xuất TOC) và `shared/settings.ts`.

- **Phase 2 — Explorer Workspace & Directory Tree (Tính năng cốt lõi):**
  - Xây dựng `explorer.html` (layout 3 cột) và `sidepanel.html`.
  - Hiện thực `file-tree.ts` bằng File System Access API với lazy-loading, đảm bảo **luôn hiển thị mọi thư mục con kể cả thư mục trống hoặc không có file `.md` trực tiếp**.
  - Hiện thực `handle-store.ts` (IndexedDB Recent Folders), `asset-resolver.ts` (relative `.md` navigation + Blob URL image cleanup) và `autoreload`.

- **Phase 3 — Options Page & Popup UI:**
  - Xây dựng giao diện `options.html` bám sát bố cục 2 màn hình tham khảo (`Theme`, `Compiler`, `Content`, `File Access`, `Site Access`, `Explorer Preferences`).
  - Xây dựng `popup.html` với nút mở Explorer/Side Panel và các quick toggles cho tab hiện tại.

- **Phase 4 — Direct Browser Mode (`file://` & Site Access):**
  - Hiện thực cơ chế kiểm tra `isAllowedFileSchemeAccess()` và hướng dẫn cấp quyền `file://`.
  - Xây dựng `file-listing.ts` nâng cấp trang thư mục `file://` của Chrome (hiển thị đầy đủ thư mục con, làm nổi bật file Markdown).
  - Xây dựng `detector.ts`, `markdown-viewer.ts` và đăng ký dynamic content script cho các origin được thêm ở **Site Access**.

- **Phase 5 — Advanced Content Plugins & Verification:**
  - Tích hợp offline bundle cho `mermaid`, `mathjax`/`katex`, `emoji`.
  - Hoàn thiện unit tests cho compiler/tree filtering và kiểm thử E2E thủ công trên Chrome.

---

## 7. Tiêu chí nghiệm thu & Test Cases (Acceptance Criteria)

| ID | Kịch bản kiểm thử | Kết quả mong đợi |
| :--- | :--- | :--- |
| **TC-01** | Mở thư mục gốc `A/` chỉ chứa thư mục con `B/` (không có file `.md`), trong `B/C/` mới có file `notes.md`. | Cây thư mục vẫn hiển thị `A/ -> B/` (không bị ẩn); người dùng click mở `B/` → thấy `C/` → mở `C/` → thấy và click đọc được `notes.md`. |
| **TC-02** | Mở thư mục hoàn toàn trống `empty-dir/` hoặc thư mục chỉ chứa `.png`/`.pdf`. | Thư mục `empty-dir/` vẫn hiển thị trên cây; khi mở rộng hiển thị trạng thái trống nhẹ nhàng (`No markdown files in this folder`). Khi bật `Show non-markdown files`, thấy các file `.png`/`.pdf`. |
| **TC-03** | Click link tương đối `[Next](./sub/chap2.md#part-1)` và ảnh `![img](../assets/pic.png)` trong Explorer. | Mở đúng `chap2.md`, cuộn tới `#part-1`; ảnh hiển thị bình thường qua `Blob URL`; chuyển sang file khác thì `Blob URL` cũ được revoke. |
| **TC-04** | Chỉnh sửa và lưu file `.md` đang mở bằng editor bên ngoài khi `autoreload` đang bật. | Nội dung trong Viewer tự động cập nhật trong ~1–2 giây mà không mất vị trí cuộn hiện tại. |
| **TC-05** | Mở `file:///path/to/folder/` trực tiếp trên tab Chrome (khi đã bật *Allow access to file URLs*). | Trang listing hiển thị rõ cấu trúc thư mục con (kể cả thư mục không có `.md`) để click đi tiếp; click vào file `.md` sẽ render giao diện Markdown theo theme đang chọn. |
| **TC-06** | Thêm và xóa origin trong **Site Access** (VD: thêm `https://raw.githubusercontent.com/*` rồi bấm `REMOVE`). | Khi bấm `ADD`, Chrome hiện hộp thoại xin quyền hợp lệ; mở URL khớp RegExp/Content-Type sẽ render Markdown. Khi bấm `REMOVE`, quyền được thu hồi và trang load lại ở dạng raw gốc. |
| **TC-07** | Thay đổi `Content Theme`, `Content Width`, các toggle trong `Compiler` (`breaks`, `footnote`, `tasklists`, `html`) và `Content` (`mermaid`, `mathjax`, `toc`). | Cấu hình lưu vào `chrome.storage` và cập nhật giao diện/kết quả render ngay lập tức; `html: true` vẫn chặn được payload `<script>alert(1)</script>` nhờ DOMPurify. |
| **TC-08** | Đóng trình duyệt, mở lại Chrome và chọn lại thư mục từ `Recent Folders`. | Extension hiển thị danh sách thư mục gần đây từ IndexedDB, xin lại quyền đọc nếu cần và khôi phục cây thư mục chính xác. |

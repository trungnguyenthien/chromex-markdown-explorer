import { existsSync, readFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');

async function buildExtensionPagesAndWorker() {
  await build({
    root: rootDir,
    publicDir: resolve(rootDir, 'public'),
    base: './',
    esbuild: {
      charset: 'ascii',
    },
    build: {
      outDir: distDir,
      emptyOutDir: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: {
          explorer: resolve(rootDir, 'explorer.html'),
          sidepanel: resolve(rootDir, 'sidepanel.html'),
          options: resolve(rootDir, 'options.html'),
          popup: resolve(rootDir, 'popup.html'),
          'service-worker': resolve(rootDir, 'src/background/service-worker.ts'),
        },
        output: {
          entryFileNames: (chunkInfo) =>
            chunkInfo.name === 'service-worker' ? 'service-worker.js' : 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });
}

async function buildContentScript() {
  await build({
    root: rootDir,
    publicDir: false,
    base: './',
    esbuild: {
      charset: 'ascii',
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      cssCodeSplit: false,
      rollupOptions: {
        input: resolve(rootDir, 'src/content/content.ts'),
        output: {
          format: 'iife',
          name: 'ChromeXMarkdownContent',
          entryFileNames: 'content.js',
          inlineDynamicImports: true,
          assetFileNames: (assetInfo) => {
            if (assetInfo.name && assetInfo.name.endsWith('.css')) {
              return 'content.css';
            }
            return 'assets/[name]-[hash][extname]';
          },
        },
      },
    },
  });

  // Fallback check if Vite named the CSS file style.css
  const styleCss = resolve(distDir, 'style.css');
  const contentCss = resolve(distDir, 'content.css');
  if (!existsSync(contentCss) && existsSync(styleCss)) {
    renameSync(styleCss, contentCss);
  }
}

function verifyManifestFiles() {
  const manifestPath = resolve(distDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('dist/manifest.json is missing');
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const pathsToCheck = [
    ...Object.values(manifest.icons ?? {}),
    manifest.action?.default_popup,
    ...Object.values(manifest.action?.default_icon ?? {}),
    manifest.options_ui?.page,
    manifest.side_panel?.default_path,
    manifest.background?.service_worker,
    ...(manifest.content_scripts ?? []).flatMap((cs) => [
      ...(cs.js ?? []),
      ...(cs.css ?? []),
    ]),
  ].filter(Boolean);

  for (const relPath of pathsToCheck) {
    const full = resolve(distDir, relPath);
    if (!existsSync(full)) {
      throw new Error(`Manifest references missing file: ${relPath}`);
    }
  }

  // Ensure Chrome-loaded JS files pass Chromium's strict IsStringUTF8 check
  // (valid UTF-8 with zero U+FFFD, surrogates, or Unicode noncharacters).
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const jsFile of ['content.js', 'service-worker.js']) {
    const buf = readFileSync(resolve(distDir, jsFile));
    const decoded = decoder.decode(buf);
    for (const ch of decoded) {
      const cp = ch.codePointAt(0);
      if (
        (cp >= 0xd800 && cp <= 0xdfff) ||
        (cp >= 0xfdd0 && cp <= 0xfdef) ||
        (cp & 0xfffe) === 0xfffe ||
        cp === 0xfffd
      ) {
        throw new Error(`${jsFile} contains Chromium-disallowed codepoint U+${cp.toString(16).toUpperCase()}`);
      }
    }
  }

  console.log(`Verified ${pathsToCheck.length} manifest asset paths and Chromium-safe UTF-8 bundles in dist/`);
}

await buildExtensionPagesAndWorker();
await buildContentScript();
verifyManifestFiles();
console.log('ChromeX Markdown Explorer build succeeded!');

/**
 * 小红书小工具（离线 zip）构建配置。
 *
 * 与网页版 `vite.config.ts` 的差别，全部来自容器 CSP：
 *   · **脚本必须外置且是经典脚本** —— 不内联、`type="module"` 也不行，
 *     所以打成 IIFE 单文件 `assets/app.js`，由 `scripts/pack-xhs.mjs` 收尾时
 *     把 `<script type="module">` 改写成 `<script defer src="./assets/app.js">`。
 *   · **语法目标 ES2017 / Chrome 61**（Android 8.1 出厂 WebView）。
 *   · 静态资源不内联，独立放 `assets/`（容器允许 base64，但独立文件更省主包）。
 */
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  define: {
    // 小工具容器内没有 localStorage：这段兼容分支在压缩时被消除
    __WEB_STORAGE_FALLBACK__: 'false',
  },
  build: {
    target: ['es2017', 'chrome61'],
    outDir: 'dist-xhs',
    emptyOutDir: true,
    assetsDir: 'assets',
    assetsInlineLimit: 0,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 5000,
    modulePreload: false,
    minify: 'esbuild',
    rollupOptions: {
      input: 'index.xhs.html',
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});

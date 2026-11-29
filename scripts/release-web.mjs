/**
 * 发布单文件 HTML 到 GitHub Pages（gh-pages 分支）。
 *
 * 背景：仓库的 Pages 源是 `gh-pages` 分支的根目录，而 `main` 放的是源码。
 * 所以「更新在线试玩页」并不是 push main，而是把 `dist/index.html` 提交到 gh-pages。
 * 手动做要切分支、复制、再切回来，容易把工作区搞乱；本脚本用 **detached worktree**
 * 在系统临时目录里完成提交，全程不碰你的工作区，也不移动本地的 gh-pages 引用。
 *
 * 用法：
 *   npm run release:web      # 先 pack 再发布
 *   node scripts/release-web.mjs   # 复用现有 dist/index.html
 *
 * 前置：dist/index.html 已存在（npm run pack 或 npm run build 产出）。
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_INDEX = join(ROOT, 'dist', 'index.html');
const VERSION_FILE = join(ROOT, 'src', 'version.ts');
const BRANCH = 'gh-pages';

/** git 调用统一走 execFileSync：传参数数组，避免路径带空格 / 中文时被 shell 拆开 */
function git(args, cwd = ROOT) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function readVersion() {
  const src = readFileSync(VERSION_FILE, 'utf8');
  const m = src.match(/^[ \t]*export[ \t]+const[ \t]+GAME_VERSION[ \t]*=[ \t]*['"]([^'"]+)['"]/m);
  if (!m) throw new Error(`未能从 ${VERSION_FILE} 解析出 GAME_VERSION`);
  return m[1];
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-`
    + `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

if (!existsSync(DIST_INDEX)) {
  console.error(`✗ 未找到 ${DIST_INDEX}`);
  console.error('  请先执行 npm run pack（或 npm run build）');
  process.exit(1);
}

const version = readVersion();
const when = stamp();

// 先确认远端有 gh-pages，否则 worktree 无从 checkout
try {
  git(['fetch', 'origin', BRANCH]);
} catch (e) {
  console.error('✗ 拉取 origin/gh-pages 失败（检查网络 / 代理 / 远端是否存在该分支）');
  console.error(String(e.stderr || e.message).trim());
  process.exit(1);
}

// 临时 worktree：放在系统临时目录，不进入仓库，因此不需要改 .gitignore
const work = join(tmpdir(), `llxcz-web-${Date.now()}`);
git(['worktree', 'add', '--detach', work, `origin/${BRANCH}`]);

let exitCode = 0;
try {
  copyFileSync(DIST_INDEX, join(work, 'index.html'));

  // 内容没变就不产生空提交（同一版本重复发布时很常见）
  const dirty = execFileSync('git', ['status', '--porcelain', 'index.html'], {
    cwd: work, encoding: 'utf8',
  }).trim();
  if (!dirty) {
    console.log('= gh-pages 上的 index.html 内容与本次构建完全一致，无需发布');
  } else {
    git(['add', 'index.html'], work);
    git(['commit', '-m', `release: ${version} (${when})`], work);
    git(['push', 'origin', `HEAD:refs/heads/${BRANCH}`], work);
    console.log(`✓ 已发布 ${version} 到 ${BRANCH}`);
    console.log('  Pages 通常需要几十秒重新构建，随后刷新线上页面即可');
  }
} catch (e) {
  exitCode = 1;
  console.error('✗ 发布失败');
  console.error(String(e.stderr || e.message).trim());
} finally {
  // 即使失败也要摘掉 worktree，否则残留目录会让下次 worktree add 报路径占用
  try {
    git(['worktree', 'remove', '--force', work]);
  } catch {
    try { rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  git(['worktree', 'prune']);
}

process.exit(exitCode);

/**
 * Before/after screenshots of the galaxy overview for 白板 #59 (docs/星圖排版量測.md). The user's data is never
 * written: the vault (without _存點 session copies) and the three galaxy settings files are copied into a scratch folder
 * under the system temp directory, the dev build runs against the copy, and the copy is deleted afterwards.
 *
 *   npm run build:dev
 *   node scripts/galaxy-shots.cjs            # writes docs/設計稿/驗收/排版59/{before,after}.png (git-ignored)
 *
 * LAYOUT_VAULT / LAYOUT_USERDATA override the source folders (defaults: the installed app's).
 */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { realpathSync } = require('node:fs');
const { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { basename, dirname, join, resolve, win32 } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const repo = resolve(__dirname, '..');
const entry = join(repo, 'out-dev', 'main', 'index.js');
const prefix = 'entropy-vault-shots-';
const outDir = join(repo, 'docs', '設計稿', '驗收', '排版59');
const size = { width: 1600, height: 900 };

function verifiedScratch(path) {
  const folder = realpathSync(path);
  assert.equal(dirname(folder), realpathSync(tmpdir()), '截圖目錄必須在系統暫存之下');
  assert.ok(basename(folder).startsWith(prefix), '截圖目錄名稱不正確');
  return folder;
}

/** Same as src/main/vault/privacy.ts opaqueKey('v', path). */
const vaultKey = (path) => 'v_' + createHash('sha256').update(win32.normalize(path).toLowerCase()).digest('hex').slice(0, 24);

async function waitFor(check, description, ms = 15_000) {
  const deadline = Date.now() + ms;
  do {
    const result = await check();
    if (result) return result;
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('等候逾時,未看到' + description);
}

/** Copies one galaxy settings file, moving the entry of the real vault's key to the copy's key. */
async function copySettings(from, to, sourceKey, copyKey) {
  let data;
  try { data = JSON.parse(await readFile(from, 'utf8')); } catch { return; }
  const vaults = data && typeof data.記憶庫 === 'object' ? data.記憶庫 : {};
  await writeFile(to, JSON.stringify({ 版本: 1, 記憶庫: vaults[sourceKey] ? { [copyKey]: vaults[sourceKey] } : {} }, null, 2));
}

async function launch() {
  await Promise.all([entry, join(repo, 'out-dev', 'preload', 'index.js'), join(repo, 'out-dev', 'renderer', 'index.html')].map((file) => stat(file)))
    .catch(() => { throw new Error('開發版尚未建置。先執行 npm run build:dev。'); });
  const appData = process.env.APPDATA || '';
  const sourceVault = process.env.LAYOUT_VAULT || join(appData, 'entropy-nexus', 'memory-vault');
  const sourceUserData = process.env.LAYOUT_USERDATA || join(appData, 'entropy-nexus-vault');
  const root = await mkdtemp(join(tmpdir(), prefix));
  try {
    const vault = join(root, 'memory-vault');
    const userData = join(root, 'user-data');
    await mkdir(userData);
    await mkdir(join(root, 'empty-app'));
    // Session savepoints are large raw transcripts and play no part in the overview.
    await cp(sourceVault, vault, { recursive: true, filter: (path) => basename(path) !== '_存點' });
    for (const name of ['galaxy-layout.json', 'galaxy-settings.json', 'galaxy-retired.json']) {
      await copySettings(join(sourceUserData, name), join(userData, name), vaultKey(sourceVault), vaultKey(vault));
    }
    await writeFile(join(userData, 'settings.dev.json'), JSON.stringify({ vaultPath: vault, reducedMotion: true }));
    await mkdir(outDir, { recursive: true });
    console.log('星圖前後截圖開始(真實資料的暫存複本)。');
    process.exitCode = await run(root) ? 0 : 1;
  } finally {
    await rm(verifiedScratch(root), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    console.log('已清理暫存複本。');
  }
}

function run(root) {
  return new Promise((done, fail) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename, root], { cwd: repo, env, stdio: 'inherit' });
    const timer = setTimeout(() => {
      if (process.platform === 'win32') execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
      else child.kill('SIGKILL');
    }, 120_000);
    child.once('error', fail);
    child.once('close', (code) => { clearTimeout(timer); done(code === 0); });
  });
}

async function shoot(root) {
  const { app, BrowserWindow } = require('electron');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  const scratch = verifiedScratch(root);
  const userData = join(scratch, 'user-data');
  app.setPath('appData', scratch);
  app.setPath('userData', userData);
  app.setPath('sessionData', userData);
  app.setAppPath(join(scratch, 'empty-app'));
  require(entry);
  const window = await waitFor(() => BrowserWindow.getAllWindows().find((win) =>
    win.webContents.getURL() === 'vault-app://app/index.html' && !win.webContents.isLoadingMainFrame()), '寶庫視窗');
  window.setContentSize(size.width, size.height);
  const js = (expression) => window.webContents.executeJavaScript(expression);
  const info = await js('window.vault.getVaultInfo()');
  assert.equal(info.exists && info.path, '自訂記憶庫', '未使用暫存記憶庫');
  await js('[...document.querySelectorAll(\'[aria-label="樓層切換"] button\')].find((b) => b.textContent.trim() === "樓上｜星象召喚盤").click()');
  await waitFor(() => js('Boolean(document.querySelector("[data-galaxy-overview] [data-group]"))'), '星系總覽');
  const capture = async (name) => {
    await delay(900);
    await window.webContents.capturePage();
    await writeFile(join(outDir, name), (await window.webContents.capturePage()).toPNG());
    console.log('已存 ' + name);
  };
  await capture('before.png');
  await js('document.querySelector("[data-arrange]").click()');
  await waitFor(() => js('Boolean(document.querySelector("[data-galaxy-dialog]"))'), '整理確認視窗');
  await js('[...document.querySelectorAll("[data-galaxy-dialog] button")].find((b) => b.textContent === "整理").click()');
  await waitFor(() => js('!document.querySelector("[data-galaxy-dialog]")'), '整理完成');
  await capture('after.png');
  window.destroy();
  app.exit(0);
}

const running = process.versions.electron ? shoot(process.argv[2]) : launch();
running.catch((error) => {
  console.error('失敗:' + error.message);
  if (process.versions.electron) require('electron').app.exit(1);
  else process.exitCode = 1;
});

# 打包桌面版：把网页构建产物复制进 app/，再用 electron-packager 出 win32-x64。
# 用法：node shell/package-desktop.mjs [--platform=win32] [--arch=x64] [--zip]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const electronDir = path.join(root, 'shell', 'electron');
const appDir = path.join(electronDir, 'app');
const outDir = path.join(root, 'shell', 'out');

function arg(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}
const platform = arg('platform', 'win32');
const arch = arg('arch', 'x64');

// 1. 复制网页产物
fs.rmSync(appDir, { recursive: true, force: true });
fs.mkdirSync(appDir, { recursive: true });
const dist = path.join(root, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('先运行 npm run build');
  process.exit(1);
}
fs.cpSync(dist, appDir, { recursive: true });

// 2. 开发期 AppID（发布时由 Steam 客户端提供，不需要这个文件）
fs.writeFileSync(path.join(appDir, 'steam_appid.txt'), process.env.STEAM_APP_ID || '480');

// 3. 打包
const packager = path.join(root, 'node_modules', '.bin', 'electron-packager');
if (!fs.existsSync(packager)) {
  console.error('缺少 @electron/packager：npm i -D @electron/packager');
  process.exit(1);
}
fs.rmSync(outDir, { recursive: true, force: true });
execFileSync(
  packager,
  [
    electronDir,
    '霓虹未央',
    `--platform=${platform}`,
    `--arch=${arch}`,
    `--out=${outDir}`,
    '--overwrite',
    '--asar',
    `--icon=${path.join(root, 'public', 'icon.ico')}`,
    '--ignore="app/.*\\.map$"',
  ],
  { stdio: 'inherit' },
);
console.log(`\n完成：${path.join(outDir, '霓虹未央-' + platform + '-' + arch)}`);
console.log('把整个目录作为 Steam depot 上传即可；exe 同目录要带 steam_api64.dll。');

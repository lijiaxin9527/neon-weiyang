// 把 Vite 产物压成一个可离线打开的单文件 HTML。
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const jsMatch = html.match(/<script[^>]*src="\.\/([^"]+\.js)"[^>]*><\/script>/);
const cssMatch = html.match(/<link[^>]*href="\.\/([^"]+\.css)"[^>]*>/);
if (!jsMatch || !cssMatch) {
  console.error('未找到构建产物中的 JS/CSS，先运行 npm run build');
  process.exit(1);
}
const js = fs.readFileSync(path.join(dist, jsMatch[1]), 'utf8');
const css = fs.readFileSync(path.join(dist, cssMatch[1]), 'utf8');
const errHook = `<script>
window.addEventListener('error', function (e) {
  var d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:8px auto auto 8px;z-index:99999;background:#7d1018;color:#ffe8e8;font:12px/1.6 monospace;padding:10px;white-space:pre-wrap;max-width:90vw;';
  d.textContent = 'ERR ' + e.message + ' @ ' + (e.filename || 'inline') + ':' + e.lineno + ':' + e.colno;
  (document.body || document.documentElement).appendChild(d);
});
</script>`;
const out = html
  .replace('<head>', '<head>' + errHook)
  .replace(/<link rel="icon"[^>]*>/g, '')
  .replace(jsMatch[0], '')
  .replace(cssMatch[0], `<style>\n${css}\n</style>`)
  .replace('</body>', () => `<script>\n(function(){"use strict";\n${js.replace(/<\/script/gi, '<\\/script')}\n})();\n</script>\n</body>`);
fs.mkdirSync('release', { recursive: true });
fs.writeFileSync(path.join('release', 'neon-weiyang.html'), out);
fs.writeFileSync(path.join('release', 'index.html'), out);
console.log(`单文件已生成：release/neon-weiyang.html（${(out.length / 1024).toFixed(1)} KB）`);

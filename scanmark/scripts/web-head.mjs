// Adds the tags iPhone Safari needs for "Add to Home Screen" (full-screen app + icon) to every exported page.
// Done after `expo export` because a custom app/+html.tsx stops SDK 58 injecting the app's scripts.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'dist';
const tags = [
  '<meta name="apple-mobile-web-app-capable" content="yes"/>',
  '<meta name="mobile-web-app-capable" content="yes"/>',
  '<meta name="apple-mobile-web-app-title" content="ScanMark"/>',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default"/>',
  '<meta name="theme-color" content="#fafafa"/>',
  '<link rel="manifest" href="/manifest.json"/>',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>',
].join('');

let n = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
  const file = path.join(dir, f);
  let html = fs.readFileSync(file, 'utf8');
  if (html.includes('apple-mobile-web-app-capable')) continue;
  html = html
    .replace(/<meta name="viewport" content="([^"]*)"/, (m, c) => (c.includes('viewport-fit') ? m : `<meta name="viewport" content="${c}, viewport-fit=cover"`))
    .replace('</head>', `${tags}</head>`);
  fs.writeFileSync(file, html);
  n++;
}
if (!n) throw new Error(`no pages updated in ${dir}`);
console.log(`web-head: updated ${n} pages`);

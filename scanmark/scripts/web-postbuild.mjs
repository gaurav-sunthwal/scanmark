// Post-processes `expo export --platform web` output in dist/:
// 1. Adds the tags iPhone Safari needs for "Add to Home Screen" (full-screen app + icon) to every page.
//    Done here because a custom app/+html.tsx stops SDK 58 injecting the app's scripts.
// 2. Moves assets/node_modules/ (the icon fonts) to assets/vendor/: hosts like Vercel never upload
//    folders named node_modules, which left every icon in the app blank.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'dist';

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const nm = path.join(dir, 'assets', 'node_modules');
if (fs.existsSync(nm)) {
  // Flatten: the nested pnpm path has more node_modules folders inside. File names already carry a content hash.
  const vendor = path.join(dir, 'assets', 'vendor');
  fs.mkdirSync(vendor, { recursive: true });
  const moves = walk(nm).map(f => {
    const to = path.join(vendor, path.basename(f));
    if (fs.existsSync(to)) throw new Error(`two bundled assets named ${path.basename(f)}`);
    fs.renameSync(f, to);
    return ['/' + path.relative(dir, f).split(path.sep).join('/'), '/' + path.relative(dir, to).split(path.sep).join('/')];
  });
  fs.rmSync(nm, { recursive: true });
  const seen = new Set();
  for (const f of walk(dir).filter(f => /\.(js|html|css|json)$/.test(f))) {
    let text = fs.readFileSync(f, 'utf8');
    const before = text;
    for (const [from, to] of moves) if (text.includes(from)) { text = text.replaceAll(from, to); seen.add(from); }
    if (text !== before) fs.writeFileSync(f, text);
  }
  // Web bundles only reference the 1x file; @2x/@3x copies of an image are never requested directly.
  const missed = moves.filter(([from]) => !seen.has(from) && !/@\dx\.\w+$/.test(from));
  if (missed.length) throw new Error(`no reference found for ${missed.map(m => m[0]).join(', ')}`);
  console.log(`web-postbuild: moved ${moves.length} bundled assets to assets/vendor`);
}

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
console.log(`web-postbuild: added home-screen tags to ${n} pages`);

// 3. Vercel: serve /login from login.html (Expo exports one .html file per screen).
fs.writeFileSync(path.join(dir, 'vercel.json'), JSON.stringify({ cleanUrls: true, trailingSlash: false }, null, 2) + '\n');

// Copies open-source browser libraries into www/vendor so the app works
// fully offline inside the APK (no CDN at runtime).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'www', 'vendor');
fs.mkdirSync(outDir, { recursive: true });

function findFile(startDir, filename, maxDepth) {
  let found = null;
  function walk(dir, depth) {
    if (found || depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.name === filename) { found = p; return; }
      if (found) return;
    }
  }
  walk(startDir, 0);
  return found;
}

function copyFrom(candidates, destName) {
  for (const c of candidates) {
    const p = path.join(root, c);
    if (fs.existsSync(p)) {
      fs.copyFileSync(p, path.join(outDir, destName));
      console.log('vendor:', destName, '<-', c);
      return true;
    }
  }
  const found = findFile(path.join(root, 'node_modules'), destName, 4);
  if (found) {
    fs.copyFileSync(found, path.join(outDir, destName));
    console.log('vendor:', destName, '<-', path.relative(root, found));
    return true;
  }
  return false;
}

const okScanner = copyFrom([
  'node_modules/html5-qrcode/html5-qrcode.min.js',
  'node_modules/html5-qrcode/dist/html5-qrcode.min.js',
  'node_modules/html5-qrcode/lib/html5-qrcode.min.js'
], 'html5-qrcode.min.js');

const okQr = copyFrom([
  'node_modules/qrcode-generator/qrcode.js',
  'node_modules/qrcode-generator/qrcode.min.js'
], 'qrcode.js');

const okPdf = copyFrom([
  'node_modules/jspdf/dist/jspdf.umd.min.js',
  'node_modules/jspdf/dist/jspdf.umd.js'
], 'jspdf.umd.min.js');

if (!okScanner || !okQr || !okPdf) {
  console.error('Missing one or more vendor libraries - run npm install first.');
  process.exit(1);
}
// Bundle the Capacitor Filesystem/Share plugins (no bundler in www/ itself)
// so label and CSV downloads reliably save/share inside the Android app.
const { execSync } = require('child_process');
try {
  const entry = path.join(root, 'scripts', 'plugins-entry.js');
  const outfile = path.join(outDir, 'capacitor-plugins.js');
  execSync('npx esbuild "' + entry + '" --bundle --format=iife --outfile="' + outfile + '"', { stdio: 'inherit', cwd: root });
  console.log('vendor: capacitor-plugins.js <- scripts/plugins-entry.js (esbuild)');
} catch (e) {
  console.error('Failed to bundle capacitor-plugins.js with esbuild - is esbuild installed (npm install)?');
  process.exit(1);
}

console.log('Build OK: vendor libraries copied to www/vendor');

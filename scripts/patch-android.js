// Adds CAMERA permission to the generated Android project so the WebView
// can be asked for camera access by the QR scanner. Idempotent.
const fs = require('fs');
const path = require('path');
const manifest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) {
  console.log('No AndroidManifest yet (cap add android has not run) - skipping patch.');
  process.exit(0);
}
let xml = fs.readFileSync(manifest, 'utf8');
if (xml.includes('android.permission.CAMERA')) {
  console.log('CAMERA permission already present.');
  process.exit(0);
}
const insert = '    <uses-permission android:name="android.permission.CAMERA" />\n' +
  '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n';
if (xml.includes('<application')) {
  xml = xml.replace('<application', insert + '    <application');
} else {
  xml = xml.replace('>', '>\n' + insert);
}
fs.writeFileSync(manifest, xml);
console.log('Added CAMERA permission to AndroidManifest.xml');

// Adds CAMERA permission to the generated Android project so the WebView
// can be asked for camera access by the QR scanner. Also sets the app
// version (v1.1) so Android treats the new APK as an update. Idempotent.
const fs = require('fs');
const path = require('path');
const manifest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) {
  console.log('No AndroidManifest yet (cap add android has not run) - skipping patch.');
  process.exit(0);
}
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('android.permission.CAMERA')) {
  const insert = '    <uses-permission android:name="android.permission.CAMERA" />\n' +
    '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n';
  if (xml.includes('<application')) {
    xml = xml.replace('<application', insert + '    <application');
  } else {
    xml = xml.replace('>', '>\n' + insert);
  }
  fs.writeFileSync(manifest, xml);
  console.log('Added CAMERA permission to AndroidManifest.xml');
} else {
  console.log('CAMERA permission already present.');
}
// App version for updates: versionCode 2 / versionName 1.1.0
const gradlePath = path.join(__dirname, '..', 'android', 'app', 'build.gradle');
if (fs.existsSync(gradlePath)) {
  let g = fs.readFileSync(gradlePath, 'utf8');
  const before = g;
  g = g.replace(/versionCode\s+\d+/, function (m) {
    const cur = parseInt(m.replace(/\D/g, ''), 10) || 0;
    return 'versionCode ' + Math.max(cur, 2);
  });
  g = g.replace(/versionName\s+"[^"]*"/, 'versionName "1.1.0"');
  if (g !== before) {
    fs.writeFileSync(gradlePath, g);
    console.log('Set versionCode>=2 and versionName 1.1.0 in build.gradle');
  } else {
    console.log('App version already 1.1.0');
  }
}

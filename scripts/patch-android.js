// Patches the generated Capacitor Android project for the Google Play
// release build (v1.3.1):
//  - CAMERA permission only (QR scanning). The template INTERNET
//    permission is removed: Shopkit works fully offline and never
//    collects or transmits data (the WhatsApp receipt share at the
//    user's tap opens the external WhatsApp/browser app).
//  - android:allowBackup="false" so nothing leaves the phone via
//    Android Auto Backup (local-only storage, as declared in Data safety).
//  - Play target API 36: compileSdkVersion/targetSdkVersion = 36 in
//    variables.gradle (required for new apps since 31 Aug 2026).
//  - versionCode 5 / versionName "1.3.1".
//  - Release signing read from android/keystore.properties (created in
//    CI from GitHub Secrets; never committed). Without that file the
//    release build type stays unsigned, so local/debug builds still work.
//  - Shopkit launcher icons from assets/play/icons when present.
// Idempotent: safe to run on a freshly generated project every CI build.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const androidDir = path.join(root, 'android');
const manifest = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) {
  console.log('No AndroidManifest yet (cap add android has not run) - skipping patch.');
  process.exit(0);
}
let xml = fs.readFileSync(manifest, 'utf8');
const beforeXml = xml;

// CAMERA permission for QR scan (camera hardware not required: front
// camera is the default, manual 4-digit entry always works).
if (!xml.includes('android.permission.CAMERA')) {
  const insert = '    <uses-permission android:name="android.permission.CAMERA" />\n' +
    '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n';
  if (xml.includes('<application')) {
    xml = xml.replace('<application', insert + '    <application');
  } else {
    xml = xml.replace('>', '>\n' + insert);
  }
  console.log('Added CAMERA permission to AndroidManifest.xml');
}

// Remove the template INTERNET permission: the app is fully offline.
// (Local WebView assets do not need it; the WhatsApp share opens the
// external app/browser, which performs any network activity itself.)
xml = xml.replace(/[ \t]*<uses-permission android:name="android\.permission\.INTERNET"[^>]*\/>\n?/g, '');

// Local-only: no Android Auto Backup of app data off the device.
xml = xml.replace(/android:allowBackup="true"/, 'android:allowBackup="false"');

if (xml !== beforeXml) {
  fs.writeFileSync(manifest, xml);
  console.log('Patched AndroidManifest.xml (CAMERA only, allowBackup=false)');
}

// Play target API 36 in variables.gradle.
const varsPath = path.join(androidDir, 'variables.gradle');
if (fs.existsSync(varsPath)) {
  let v = fs.readFileSync(varsPath, 'utf8');
  const vBefore = v;
  v = v.replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 36');
  v = v.replace(/targetSdkVersion\s*=\s*\d+/, 'targetSdkVersion = 36');
  if (v !== vBefore) {
    fs.writeFileSync(varsPath, v);
    console.log('Set compileSdkVersion/targetSdkVersion = 36 in variables.gradle');
  }
}

// App version: versionCode 5 / versionName "1.3.1", plus release signing
// configuration driven by android/keystore.properties when present.
const gradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(gradlePath)) {
  let g = fs.readFileSync(gradlePath, 'utf8');
  const before = g;
  g = g.replace(/versionCode\s+\d+/, function (m) {
    const cur = parseInt(m.replace(/\D/g, ''), 10) || 0;
    return 'versionCode ' + Math.max(cur, 5);
  });
  g = g.replace(/versionName\s+"[^"]*"/, 'versionName "1.3.1"');

  // Keystore-properties loader at the top of the file (once).
  if (!g.includes('shopkitKeystoreProperties')) {
    const loader = [
      '',
      '// Play release signing: credentials come from android/keystore.properties',
      '// (written in CI from GitHub Secrets; never committed to the repo).',
      'def shopkitKeystoreProperties = new Properties()',
      "def shopkitKeystorePropertiesFile = rootProject.file('keystore.properties')",
      'if (shopkitKeystorePropertiesFile.exists()) {',
      '    shopkitKeystoreProperties.load(new FileInputStream(shopkitKeystorePropertiesFile))',
      '}',
      ''
    ].join('\n');
    g = g.replace("apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'\n" + loader);
  }

  // signingConfigs block before buildTypes (once).
  if (!g.includes('shopkitRelease')) {
    const signing = [
      '    signingConfigs {',
      '        shopkitRelease {',
      '            if (shopkitKeystorePropertiesFile.exists()) {',
      "                storeFile rootProject.file(shopkitKeystoreProperties['storeFile'])",
      "                storePassword shopkitKeystoreProperties['storePassword']",
      "                keyAlias shopkitKeystoreProperties['keyAlias']",
      "                keyPassword shopkitKeystoreProperties['keyPassword']",
      '            }',
      '        }',
      '    }',
      ''
    ].join('\n');
    g = g.replace('    buildTypes {', signing + '    buildTypes {');
  }

  // Attach the signing config to the release build type only when a
  // keystore.properties file is present (unsigned otherwise).
  if (!g.includes('signingConfig signingConfigs.shopkitRelease')) {
    g = g.replace(/(\n\s*release\s*\{)/, '$1\n            if (shopkitKeystorePropertiesFile.exists()) {\n                signingConfig signingConfigs.shopkitRelease\n            }');
  }

  if (g !== before) {
    fs.writeFileSync(gradlePath, g);
    console.log('Set versionCode>=5 / versionName 1.3.1 and release signing config in build.gradle');
  } else {
    console.log('build.gradle already patched for 1.3.1');
  }
}

// Shopkit launcher icons (assets/play/icons/<density>/... -> res/<density>/...).
const iconsSrc = path.join(root, 'assets', 'play', 'icons');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
if (fs.existsSync(iconsSrc) && fs.existsSync(resDir)) {
  let copied = 0;
  for (const entry of fs.readdirSync(iconsSrc, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const srcDir = path.join(iconsSrc, entry.name);
    const dstDir = path.join(resDir, entry.name);
    fs.mkdirSync(dstDir, { recursive: true });
    for (const f of fs.readdirSync(srcDir)) {
      fs.copyFileSync(path.join(srcDir, f), path.join(dstDir, f));
      copied++;
    }
  }
  if (copied) console.log('Copied ' + copied + ' Shopkit launcher icon files into res/');
  const bgFile = path.join(resDir, 'drawable', 'ic_launcher_background.xml');
  if (fs.existsSync(bgFile)) {
    fs.writeFileSync(bgFile, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B3D5C</color>\n</resources>\n');
    console.log('Set adaptive-icon background to Shopkit navy #0B3D5C');
  }
}
console.log('patch-android done');

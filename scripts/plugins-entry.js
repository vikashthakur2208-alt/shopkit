// Bundled by esbuild (see scripts/build.js) into www/vendor/capacitor-plugins.js
// so the plain-script web app can use the native Filesystem + Share plugins
// for reliable label/CSV save on Android (no module bundler in www/).
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

window.CapacitorFilesystem = Filesystem;
window.CapacitorDirectory = Directory;
window.CapacitorShare = Share;

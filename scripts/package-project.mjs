import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const ROOT = process.cwd();
const OUT_ZIP = path.join(ROOT, 'public', 'dark-night-last-survivor-project.zip');

const INCLUDE_FILES = [
  '.env.example',
  'capacitor.config.json',
  'index.html',
  'metadata.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
];

const INCLUDE_DIRS = ['src', 'public', 'dist', 'android', 'scripts'];

const EXCLUDE_NAMES = new Set([
  'node_modules',
  '.git',
  '.playwright-cli',
  '.gradle',
  'build',
  'dark-night-last-survivor-project.zip',
]);

function addDirToZip(zip, absDir, zipPrefix) {
  if (!fs.existsSync(absDir)) return;
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    if (EXCLUDE_NAMES.has(entry.name)) continue;
    const absPath = path.join(absDir, entry.name);
    const relZipPath = path.posix.join(zipPrefix, entry.name);
    if (entry.isDirectory()) {
      addDirToZip(zip, absPath, relZipPath);
    } else if (entry.isFile()) {
      const data = fs.readFileSync(absPath);
      zip.file(relZipPath, data);
    }
  }
}

async function main() {
  const zip = new JSZip();

  for (const file of INCLUDE_FILES) {
    const abs = path.join(ROOT, file);
    if (fs.existsSync(abs)) {
      zip.file(file, fs.readFileSync(abs));
    }
  }

  for (const dir of INCLUDE_DIRS) {
    addDirToZip(zip, path.join(ROOT, dir), dir);
  }

  zip.file(
    'ANDROID_BUILD_README.txt',
    [
      'DARK NIGHT: THE LAST SURVIVOR — Complete Source + Android Studio Project',
      '=======================================================================',
      '',
      'Included inside this archive:',
      '- Full source code (src/, index.html, package.json, vite.config.ts)',
      '- Compiled offline web bundle (dist/)',
      '- Capacitor configuration (capacitor.config.json)',
      '- Complete Android Studio Gradle project (android/) with landscape orientation,',
      '  app name DARK NIGHT, custom launcher icons, and offline local assets.',
      '',
      'To build an installable Android APK:',
      '1. Install dependencies & sync (if editing source):',
      '   npm install && npm run build && npx cap sync android',
      '2. Open the android/ folder in Android Studio OR run from terminal:',
      '   cd android && ./gradlew assembleRelease',
      '   (APK output: android/app/build/outputs/apk/release/app-release.apk)',
      '',
    ].join('\n'),
  );

  fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(OUT_ZIP, buffer);
  const mb = (buffer.length / (1024 * 1024)).toFixed(2);
  console.log(`Packaged ${OUT_ZIP} (${mb} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

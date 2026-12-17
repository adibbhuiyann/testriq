/* Copies the app's files from the repository into desktop/app, the folder the installer carries.
   The same files the Android app bundles (android/app/build.gradle, copyWebAssets), plus the
   Windows speech bridge and the fonts. Run by `npm start` and `npm run dist`. */
const fs = require("node:fs");
const path = require("node:path");

const repo = path.join(__dirname, "..", "..");
const out = path.join(__dirname, "..", "app");
const files = ["index.html", "bank.js", "config.js", "manifest.json", "icon.svg", "logo.svg", "privacy.html", "web/web.css", "web/web.js", "web/icon-96.png", "web/sajid.jpg", "web/zara.jpg", "web/fonts/source-serif-4.woff2", "web/fonts/source-serif-4-italic.woff2", "web/fonts/OFL.txt"];

fs.rmSync(out, { recursive: true, force: true });
for (const f of files) {
  const from = path.join(repo, f);
  if (!fs.existsSync(from)) throw new Error("Missing app file: " + f);
  fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
  fs.copyFileSync(from, path.join(out, f));
}
fs.cpSync(path.join(__dirname, "..", "app-extra"), out, { recursive: true });
console.log(`Copied ${files.length} app files and the Windows extras into desktop/app`);

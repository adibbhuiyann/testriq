/* Copies the app's files from the repository into desktop/app, the folder the installer carries.
   The same files the Android app bundles (android/app/build.gradle, copyWebAssets), plus the
   Windows speech bridge and the fonts. Run by `npm start` and `npm run dist`. */
const fs = require("node:fs");
const path = require("node:path");

const repo = path.join(__dirname, "..", "..");
const out = path.join(__dirname, "..", "app");
const files = ["index.html", "bank.js", "config.js", "manifest.json", "icon.svg", "logo.svg", "privacy.html", "web/web.css", "web/web.js", "web/icon-96.png", "web/fonts/OFL.txt",
  ...fs.readdirSync(path.join(repo, "web", "fonts")).filter((f) => f.endsWith(".woff2")).map((f) => "web/fonts/" + f),
  ...fs.readdirSync(path.join(repo, "web", "img")).filter((f) => f.endsWith(".webp")).map((f) => "web/img/" + f)];

fs.rmSync(out, { recursive: true, force: true });
for (const f of files) {
  const from = path.join(repo, f);
  if (!fs.existsSync(from)) throw new Error("Missing app file: " + f);
  fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
  fs.copyFileSync(from, path.join(out, f));
}
fs.cpSync(path.join(__dirname, "..", "app-extra"), out, { recursive: true });

// The version people see is the app's release name, the same as on Google Play
// (android/version.properties, e.g. 1.0.3.5). The updater keeps its own number in package.json
// (1.1.x, set by the build on GitHub), which only ever goes up, so installed PCs always update.
const props = fs.readFileSync(path.join(repo, "android", "version.properties"), "utf8");
const shown = ((props.match(/^VERSION_NAME=(.+)$/m) || [])[1] || "").trim();
if (!/^\d+(\.\d+){1,3}$/.test(shown)) throw new Error("No VERSION_NAME in android/version.properties");
// for Settings > Version inside the app (main.js hands it to the page)
fs.writeFileSync(path.join(out, "version.json"), JSON.stringify({ name: shown }) + "\n");
// for Windows' list of installed apps: the installer runs this after writing its own entry
fs.writeFileSync(
  path.join(__dirname, "..", "build", "installer.nsh"),
  `; Written by scripts/copy-app.js: Windows lists Testriq under its release name.\n!macro customInstall\n  WriteRegStr SHELL_CONTEXT "\${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${shown}"\n!macroend\n`,
);
console.log(`Copied ${files.length} app files and the Windows extras into desktop/app (Testriq ${shown})`);

/* Testriq for Windows.

   The same app as the web and Android versions, in its own window. Its files travel inside the
   installer (copied from the repository by scripts/copy-app.js) and are served from
   testriq://app/, so practice works without the internet; the AI examiner, the cloud voice,
   speech-to-text and accounts use the Testriq server as the phone app does.

   Before the page's own scripts run, desktop.js is placed first in <head>: it gives the app the
   speech bridge Android provides natively (see app-extra/desktop.js). */
const { app, BrowserWindow, Menu, nativeTheme, net, protocol, session, shell, ipcMain, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const startUpdates = require("./updates");

const SCHEME = "testriq";
const ORIGIN = `${SCHEME}://app`;
const ROOT = path.join(__dirname, "app");
const PAPER = { light: "#f4f6fb", dark: "#09090a" };
// The release name people see (1.0.3.5), from app/version.json, which scripts/copy-app.js writes.
// app.getVersion() is the updater's own number (1.1.x) and is never shown.
let SHOWN = "";
try {
  SHOWN = String(JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8")).name || "");
} catch {}
// The build on GitHub starts each new app once with --smoke-test before publishing it: the app opens,
// checks that the page and its speech bridge loaded, and quits with 0, or with an error code.
const SMOKE = process.argv.includes("--smoke-test");

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

// One window: opening Testriq again brings the first one forward.
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId("com.symetree.testriq");

/* ---------------------------------------------------------------- the app's files */
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

function indexHtml(file) {
  let html = fs.readFileSync(file, "utf8");
  // the speech bridge first, before any of the app's scripts
  html = html.replace(/<head>/i, '<head>\n<script src="desktop.js"></script>');
  // the fonts from inside the app instead of Google's servers
  html = html.replace(/<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*>/i, '<link rel="stylesheet" href="fonts/fonts.css">');
  return html;
}

async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== "app") return new Response("Not found", { status: 404 });
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) return new Response("Forbidden", { status: 403 });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response("Not found", { status: 404 });
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const headers = { "Content-Type": type, "Cache-Control": "no-cache" };
  if (rel === "index.html") return new Response(indexHtml(file), { headers });
  const r = await net.fetch(pathToFileURL(file).toString());
  return new Response(r.body, { headers });
}

/* ---------------------------------------------------------------- the window */
const statePath = () => path.join(app.getPath("userData"), "window.json");
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    const area = screen.getDisplayMatching(b).workArea;
    const visible = b.x + 80 < area.x + area.width && b.y + 40 < area.y + area.height && b.x + b.width - 80 > area.x && b.y >= area.y - 10;
    return visible ? b : null;
  } catch {
    return null;
  }
}

let win = null;
function createWindow() {
  const b = savedBounds();
  const work = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: b ? b.width : Math.min(1360, Math.round(work.width * 0.86)),
    height: b ? b.height : Math.min(880, Math.round(work.height * 0.9)),
    x: b ? b.x : undefined,
    y: b ? b.y : undefined,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: "Testriq",
    icon: path.join(__dirname, "build", "icon.png"),
    backgroundColor: nativeTheme.shouldUseDarkColors ? PAPER.dark : PAPER.light,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      backgroundThrottling: false,
      // no developer tools in the installed app, so its pages can't be inspected or changed
      devTools: !app.isPackaged,
    },
  });
  if (b && b.max) win.maximize();
  win.once("ready-to-show", () => win.show());
  const keep = () => {
    if (!win || win.isMinimized()) return;
    const max = win.isMaximized();
    const r = max ? win.getNormalBounds() : win.getBounds();
    try {
      fs.writeFileSync(statePath(), JSON.stringify({ ...r, max }));
    } catch {}
  };
  if (!SMOKE) win.on("close", keep);

  // Links to the website, Google Play, email and so on open outside the app.
  const outside = (u) => {
    if (/^(https?:|mailto:)/i.test(u)) shell.openExternal(u);
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(ORIGIN + "/")) outside(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (url.startsWith(ORIGIN + "/")) return;
    e.preventDefault();
    outside(url);
  });
  win.webContents.on("render-process-gone", () => {
    if (win && !win.isDestroyed()) win.reload();
  });
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    } else if (input.key === "F5" || (input.control && input.key.toLowerCase() === "r")) {
      win.webContents.reload();
      e.preventDefault();
    } else if (input.control && input.shift && input.key.toLowerCase() === "i" && !app.isPackaged) {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });
  if (SMOKE) {
    const give = (code) => app.exit(code);
    const limit = setTimeout(() => give(3), 90000);
    win.webContents.once("did-fail-load", () => give(4));
    win.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        try {
          const ok = await win.webContents.executeJavaScript(
            "!!(window.TestriqSpeech && window.TestriqDesktop && /^\\d+(\\.\\d+)+$/.test(window.TestriqDesktop.version) && document.getElementById('main') && document.getElementById('main').children.length)",
          );
          clearTimeout(limit);
          give(ok ? 0 : 2);
        } catch {
          give(5);
        }
      }, 4000);
    });
  }
  win.loadURL(`${ORIGIN}/index.html`);
}

/* ---------------------------------------------------------------- start */
app.on("second-instance", () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  protocol.handle(SCHEME, serve);
  const ses = session.defaultSession;
  // The build's self-check runs offline, so GitHub's test machine is never counted as a user.
  if (SMOKE) ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (d, done) => done({ cancel: true }));
  const ours = (u) => String(u || "").startsWith(ORIGIN + "/");
  // the microphone (for speaking tests), notifications and the clipboard, for the app's own pages only
  const allowed = new Set(["media", "notifications", "clipboard-sanitized-write", "clipboard-read", "fullscreen", "speaker-selection"]);
  ses.setPermissionRequestHandler((wc, permission, done, details) => {
    const okMedia = permission !== "media" || !(details.mediaTypes || []).includes("video");
    done(allowed.has(permission) && okMedia && ours(details.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && String(origin || "").startsWith(ORIGIN));

  // Settings > Version shows the release name
  ipcMain.on("testriq:version", (e) => {
    e.returnValue = SHOWN || app.getVersion();
  });

  // the title bar follows the app's light or dark look
  ipcMain.on("testriq:theme", (_e, mode) => {
    nativeTheme.themeSource = mode === "dark" ? "dark" : mode === "light" ? "light" : "system";
    if (win && !win.isDestroyed()) win.setBackgroundColor(mode === "dark" ? PAPER.dark : PAPER.light);
  });

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "Testriq", submenu: [{ role: "reload" }, { type: "separator" }, { role: "quit" }] },
      { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
      { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    ]),
  );
  createWindow();
  if (!SMOKE) startUpdates();
});

app.on("window-all-closed", () => app.quit());

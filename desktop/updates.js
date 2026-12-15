/* Updates: the installer's home is the "windows" release on GitHub. A new build is fetched quietly
   in the background and put in place the next time Testriq closes, so practice is never interrupted. */
const { app } = require("electron");

module.exports = function startUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch {
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("error", () => {}); // offline, or no newer build: try again later
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000);
  setInterval(check, 6 * 60 * 60 * 1000);
};

/* The little the page may ask of Windows: which app this is, its version, and the title bar's light or dark look. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("TestriqDesktop", {
  platform: process.platform,
  version: String(ipcRenderer.sendSync("testriq:version") || ""),
  setTheme: (mode) => ipcRenderer.send("testriq:theme", String(mode || "")),
});

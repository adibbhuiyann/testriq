/* The little the page may ask of Windows: which app this is, and the title bar's light or dark look. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("TestriqDesktop", {
  platform: process.platform,
  setTheme: (mode) => ipcRenderer.send("testriq:theme", String(mode || "")),
});

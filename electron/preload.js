// Small, safe bridge so the page can ask the desktop window to switch between
// the full (maximized) layout and the compact mini-player window.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("soundarisDesktop", {
  getLayout: () => ipcRenderer.invoke("layout:get"),
  setLayout: (mode) => ipcRenderer.invoke("layout:set", mode),
  fitHeight: (height) => ipcRenderer.invoke("layout:fit", height),
  setOnTop: (on) => ipcRenderer.invoke("layout:onTop", Boolean(on)),
  pickFolder: () => ipcRenderer.invoke("dialog:pickFolder"),
});

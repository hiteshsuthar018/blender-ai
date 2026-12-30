"use strict";

const { contextBridge, ipcRenderer } = require("electron");
// Only the small fixed local API is exposed. The renderer never receives the
// authentication token, arbitrary network access, or general Node primitives.
contextBridge.exposeInMainWorld("sceneAPI", {
  status: () => ipcRenderer.invoke("scene:status"),
  generate: (prompt) => ipcRenderer.invoke("scene:generate", prompt),
  confirm: (id) => ipcRenderer.invoke("scene:confirm", id),
  discard: (id) => ipcRenderer.invoke("scene:discard", id),
  minimize: () => ipcRenderer.send("window-minimize"),
  close: () => ipcRenderer.send("window-close"),
});

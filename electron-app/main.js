"use strict";

const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("node:path");

const token = process.env.BLENDER_AI_TOKEN;
const port = Number(process.env.PORT || 3001);
if (!/^[0-9a-f]{64}$/i.test(token || "") || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error("Set BLENDER_AI_TOKEN and the valid local PORT before starting Electron.");
}
const server = `http://127.0.0.1:${port}`;
let mainWindow;

function assertSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error("Unexpected IPC sender.");
  }
}
async function request(route, body) {
  const response = await fetch(server + route, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(body ? 60000 : 3000),
  });
  return { ok: response.ok, data: await response.json() };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420, height: 720, minWidth: 380, minHeight: 600,
    resizable: true, frame: false, transparent: false, backgroundColor: "#0d0d0f",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
    icon: path.join(__dirname, "icon.png"),
  });
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

ipcMain.handle("scene:status", (event) => {
  assertSender(event);
  return request("/status");
});
ipcMain.handle("scene:generate", (event, prompt) => {
  assertSender(event);
  if (typeof prompt !== "string" || prompt.length > 1000) throw new Error("Invalid prompt.");
  return request("/generate", { prompt });
});
for (const action of ["confirm", "discard"]) {
  ipcMain.handle(`scene:${action}`, (event, id) => {
    assertSender(event);
    if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id)) throw new Error("Invalid preview.");
    return request(`/${action}`, { id });
  });
}
ipcMain.on("window-minimize", (event) => { assertSender(event); mainWindow.minimize(); });
ipcMain.on("window-close", (event) => { assertSender(event); mainWindow.close(); });

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

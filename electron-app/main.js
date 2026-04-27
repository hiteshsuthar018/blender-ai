/**
 * main.js — Electron Entry Point
 * Creates the desktop window and loads the UI
 */

const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 720,
    minWidth: 380,
    minHeight: 600,
    resizable: true,
    frame: false,           // Custom title bar
    transparent: false,
    backgroundColor: "#0d0d0f",
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false, // Simplified for MVP
    },
    icon: path.join(__dirname, "icon.png"), // optional
  });

  mainWindow.loadFile("index.html");

  // Uncomment to open DevTools during development:
  // mainWindow.webContents.openDevTools();
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// Handle window controls from renderer (custom title bar)
ipcMain.on("window-minimize", () => mainWindow.minimize());
ipcMain.on("window-close", () => mainWindow.close());

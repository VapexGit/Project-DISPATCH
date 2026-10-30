import { BrowserWindow, app, dialog, ipcMain, shell } from "electron";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CoordinatorProcess } from "./coordinator-process.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(app.getAppPath(), "..", "..");
const port = 4100;

let window: BrowserWindow | null = null;

const coordinator = new CoordinatorProcess({
  script: app.isPackaged
    ? join(process.resourcesPath, "coordinator", "coordinator.mjs")
    : join(repoRoot, "packages", "coordinator", "dist", "main.js"),
  dashboardDir: app.isPackaged ? join(process.resourcesPath, "dashboard") : join(repoRoot, "packages", "dashboard", "dist"),
  dataDir: app.getPath("userData"),
  port,
  logFile: join(app.getPath("userData"), "coordinator.log"),
  onUnexpectedExit: (logTail) => void recoverFromCrash(logTail),
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 960,
    minHeight: 640,
    title: "Dispatch",
    backgroundColor: "#0d0c0a",
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: join(here, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  created.once("ready-to-show", () => created.show());
  created.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
  created.on("focus", () => created.flashFrame(false));
  created.on("closed", () => {
    window = null;
  });
  void created.loadURL(coordinator.url);
  return created;
}

async function recoverFromCrash(logTail: string): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: "error",
    title: "Coordinator stopped",
    message: "The coordinator stopped unexpectedly.",
    detail: logTail.slice(-1500),
    buttons: ["Restart", "Quit"],
    defaultId: 0,
  });
  if (response !== 0) return app.quit();
  try {
    await coordinator.start();
    window?.reload();
  } catch (error) {
    dialog.showErrorBox("Dispatch could not restart the coordinator", errorMessage(error));
    app.quit();
  }
}

async function boot(): Promise<void> {
  try {
    await coordinator.start();
  } catch (error) {
    dialog.showErrorBox("Dispatch could not start the coordinator", errorMessage(error));
    return app.quit();
  }
  window = createWindow();
}

ipcMain.handle("folder:choose", async (_event, title: unknown) => {
  const options = {
    title: typeof title === "string" ? title : "Choose a folder",
    properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[],
  };
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
});

ipcMain.on("window:attention", () => {
  if (window && !window.isFocused()) window.flashFrame(true);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (!coordinator.running) return;
    event.preventDefault();
    void coordinator.stop().finally(() => app.quit());
  });
  app.setAppUserModelId("dev.dispatch.workspace");
  void app.whenReady().then(boot);
}

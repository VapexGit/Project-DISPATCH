import { BrowserWindow, app, dialog, ipcMain, session, shell } from "electron";
import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CoordinatorProcess } from "./coordinator-process.js";
import { type LaunchTarget, launchTarget, windowUrl } from "./launch-target.js";
import { canOpenExternal, staysOnCoordinator } from "./navigation.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(app.getAppPath(), "..", "..");
const port = 4100;
const cascadeOffset = 32;
const zoomStep = 0.5;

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

function cascadeFrom(anchor: BrowserWindow | undefined): { x?: number; y?: number } {
  if (!anchor) return {};
  const [x = 0, y = 0] = anchor.getPosition();
  return { x: x + cascadeOffset, y: y + cascadeOffset };
}

function isDirectory(path: string): boolean | null {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? null;
}

function targetOf(argv: readonly string[], workingDirectory: string): LaunchTarget | null {
  return launchTarget(argv, process.defaultApp ? 2 : 1, workingDirectory, isDirectory);
}

function createWindow(target: LaunchTarget | null): void {
  const created = new BrowserWindow({
    ...cascadeFrom(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().at(-1)),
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
  const coordinatorUrl = new URL(coordinator.url);
  created.webContents.setWindowOpenHandler(({ url }) => {
    if (canOpenExternal(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const guardNavigation = (event: { url: string; preventDefault(): void }): void => {
    if (!staysOnCoordinator(event.url, coordinatorUrl)) event.preventDefault();
  };
  created.webContents.on("will-frame-navigate", guardNavigation);
  created.webContents.on("will-redirect", guardNavigation);
  created.webContents.on("before-input-event", (event, input) => {
    const zoomInKey = input.key === "=" || input.key === "+";
    if (input.type !== "keyDown" || !input.control || input.alt || !zoomInKey) return;
    event.preventDefault();
    created.webContents.setZoomLevel(created.webContents.getZoomLevel() + zoomStep);
  });
  created.on("focus", () => created.flashFrame(false));
  void created.loadURL(windowUrl(coordinator.url, target));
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
    for (const open of BrowserWindow.getAllWindows()) open.reload();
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
  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (new URL(details.url).origin === coordinator.url && coordinator.running) {
      details.requestHeaders["Authorization"] = coordinator.authorization;
    }
    callback({ requestHeaders: details.requestHeaders });
  });
  createWindow(targetOf(process.argv, process.cwd()));
}

ipcMain.handle("folder:choose", async (event, title: unknown) => {
  const options = {
    title: typeof title === "string" ? title : "Choose a folder",
    properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[],
  };
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
});

ipcMain.on("window:attention", (event) => {
  const sender = BrowserWindow.fromWebContents(event.sender);
  if (sender && !sender.isFocused()) sender.flashFrame(true);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv, workingDirectory) => {
    if (BrowserWindow.getAllWindows().length > 0) createWindow(targetOf(argv, workingDirectory));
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

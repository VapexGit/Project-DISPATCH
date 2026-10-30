import electron = require("electron");

electron.contextBridge.exposeInMainWorld("desktop", {
  chooseFolder: (title: string): Promise<string | null> => electron.ipcRenderer.invoke("folder:choose", title),
  requestAttention: (): void => electron.ipcRenderer.send("window:attention"),
});

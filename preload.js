const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  saveEntry: (data) => ipcRenderer.invoke("save-entry", data),
  getEntries: () => ipcRenderer.invoke("get-entries"),
  openFileLocation: (path) => ipcRenderer.invoke("open-file-location", path),
  getEntryById: (id) => ipcRenderer.invoke("get-entry-by-id", id),
  pickFiles: () => ipcRenderer.invoke("pick-files"),
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  getRootFolder: () => ipcRenderer.invoke("get-root-folder"),
  setRootFolder: (folderPath) => ipcRenderer.invoke("set-root-folder", folderPath),
  getUneditedFiles: () => ipcRenderer.invoke("get-unedited-files"),
  insertUneditedFile: (filePath) => ipcRenderer.invoke("insert-unedited-file", filePath),
  getNextControlNo: () => ipcRenderer.invoke("get-next-control-no"),
  deleteEntry: (id) => ipcRenderer.invoke("delete-entry", id),
  filterEntries: (filters) => ipcRenderer.invoke("filter-entries", filters),
  getDashboardStats: (filters) => ipcRenderer.invoke("get-dashboard-stats", filters),
  getDashboardYears: () => ipcRenderer.invoke("get-dashboard-years"),
  getDashboardMonths: (year) => ipcRenderer.invoke("get-dashboard-months", year),


});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kiosk', {
  getBootstrap: () => ipcRenderer.invoke('kiosk:getBootstrap'),
  offlineShowStatus: () => ipcRenderer.invoke('kiosk:offlineShowStatus'),
  startOfflineShow: () => ipcRenderer.invoke('kiosk:startOfflineShow'),
  stopOfflineShow: () => ipcRenderer.invoke('kiosk:stopOfflineShow'),
  openOfflineShowUi: (payload) => ipcRenderer.invoke('kiosk:openOfflineShowUi', payload || {}),
  getSession: () => ipcRenderer.invoke('kiosk:getSession'),
  startSession: (partial) => ipcRenderer.invoke('kiosk:startSession', partial),
  endSession: () => ipcRenderer.invoke('kiosk:endSession'),
  onSession: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('session:status', handler);
    return () => ipcRenderer.removeListener('session:status', handler);
  },
  listEvents: (payload) => ipcRenderer.invoke('kiosk:listEvents', payload || {}),
  getConnectivity: () => ipcRenderer.invoke('kiosk:getConnectivity'),
  refreshConnectivity: (payload) => ipcRenderer.invoke('kiosk:refreshConnectivity', payload || {}),
  runCloudDiagnostics: () => ipcRenderer.invoke('kiosk:runCloudDiagnostics'),
  openDevTools: () => ipcRenderer.invoke('kiosk:openDevTools'),
  writeClipboardText: (text) => ipcRenderer.invoke('kiosk:writeClipboardText', text),
  openLogsFolder: () => ipcRenderer.invoke('kiosk:openLogsFolder'),
  setCloudMode: (payload) => ipcRenderer.invoke('kiosk:setCloudMode', payload),
  saveRailwayToken: (payload) => ipcRenderer.invoke('kiosk:saveRailwayToken', payload),
  clearRailwayToken: () => ipcRenderer.invoke('kiosk:clearRailwayToken'),
  getStationLabel: () => ipcRenderer.invoke('kiosk:getStationLabel'),
  saveStationLabel: (payload) => ipcRenderer.invoke('kiosk:saveStationLabel', payload),
  syncFromCloud: (payload) => ipcRenderer.invoke('kiosk:syncFromCloud', payload || {}),
  setOutputArmed: (payload) => ipcRenderer.invoke('kiosk:setOutputArmed', payload),
  openDisplayPreview: (payload) => ipcRenderer.invoke('kiosk:openDisplayPreview', payload),
  closeDisplayPreview: (payload) => ipcRenderer.invoke('kiosk:closeDisplayPreview', payload),
  weblinkedGetState: () => ipcRenderer.invoke('kiosk:weblinkedGetState'),
  weblinkedApplySimpleSettings: (payload) =>
    ipcRenderer.invoke('kiosk:weblinkedApplySimpleSettings', payload),
  weblinkedGetPreviewFrame: (payload) =>
    ipcRenderer.invoke('kiosk:weblinkedGetPreviewFrame', payload || {}),
  weblinkedSendInput: (payload) => ipcRenderer.invoke('kiosk:weblinkedSendInput', payload),
  weblinkedExecuteScript: (payload) =>
    ipcRenderer.invoke('kiosk:weblinkedExecuteScript', payload),
  weblinkedRemoveOrphans: (payload) =>
    ipcRenderer.invoke('kiosk:weblinkedRemoveOrphans', payload || {}),
  weblinkedStatus: () => ipcRenderer.invoke('kiosk:weblinkedStatus'),
  weblinkedDiagnostics: () => ipcRenderer.invoke('kiosk:weblinkedDiagnostics'),
  listSystemDisplays: () => ipcRenderer.invoke('kiosk:listSystemDisplays'),
  pptBridgeStatus: (payload) => ipcRenderer.invoke('kiosk:pptBridgeStatus', payload || {}),
  vmixBridgeStatus: (payload) => ipcRenderer.invoke('kiosk:vmixBridgeStatus', payload || {}),
  listDisplayClients: (payload) => ipcRenderer.invoke('kiosk:listDisplayClients', payload || {}),
  commandDisplayClient: (payload) =>
    ipcRenderer.invoke('kiosk:commandDisplayClient', payload || {}),
  deleteDisplayClient: (payload) =>
    ipcRenderer.invoke('kiosk:deleteDisplayClient', payload || {}),
  getSystemHealth: () => ipcRenderer.invoke('kiosk:getSystemHealth'),
  startWebLinked: (payload) => ipcRenderer.invoke('kiosk:startWebLinked', payload),
  stopWebLinked: () => ipcRenderer.invoke('kiosk:stopWebLinked'),
  getNdiNetwork: () => ipcRenderer.invoke('kiosk:getNdiNetwork'),
  setNdiNetwork: (payload) => ipcRenderer.invoke('kiosk:setNdiNetwork', payload || {}),
  shutdownKiosk: (payload) => ipcRenderer.invoke('kiosk:shutdown', payload),
  setCameraMode: (payload) => ipcRenderer.invoke('kiosk:setCameraMode', payload),
  remoteEmbedOpen: (payload) => ipcRenderer.invoke('kiosk:remoteEmbedOpen', payload),
  remoteEmbedBounds: (bounds) => ipcRenderer.invoke('kiosk:remoteEmbedBounds', bounds),
  remoteEmbedHide: () => ipcRenderer.invoke('kiosk:remoteEmbedHide'),
  remoteEmbedShow: (bounds) => ipcRenderer.invoke('kiosk:remoteEmbedShow', bounds),
  remoteEmbedClose: () => ipcRenderer.invoke('kiosk:remoteEmbedClose'),
});

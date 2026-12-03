const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cobreAccount', {
  status: () => ipcRenderer.invoke('cid:status'),
  login: (d) => ipcRenderer.invoke('cid:login', d),
  savedLogin: () => ipcRenderer.invoke('cid:saved-login'),
  savedPassword: (server, email) => ipcRenderer.invoke('cid:saved-password', server, email),
  forgetPassword: () => ipcRenderer.invoke('cid:forget-password'),
  logout: () => ipcRenderer.invoke('cid:logout'),
  devices: () => ipcRenderer.invoke('cid:devices'),
  hostRequests: () => ipcRenderer.invoke('cid:hostRequests'),
  approveHostAccess: (id) => ipcRenderer.invoke('cid:hostApprove', id),
  denyHostAccess: (id) => ipcRenderer.invoke('cid:hostDeny', id),
  authorizeDevice: (code) => ipcRenderer.invoke('cid:authorizeDevice', code),
  remove: (id) => ipcRenderer.invoke('cid:remove', id),
  close: () => ipcRenderer.invoke('cid:close'),
  never: () => ipcRenderer.invoke('cid:never'),
  onLink: (cb) => ipcRenderer.on('cid:link', (_e, v) => cb(v)),
});

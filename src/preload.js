// Bridge between the page and the main process. The page never sees the API key.
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('rec', {
  settings: { get: inv('settings:get'), set: inv('settings:set'), testKey: inv('settings:testKey'), pickDir: inv('settings:pickDir') },
  perm: { prepare: inv('perm:prepare'), openSettings: inv('perm:openSettings') },
  list: inv('rec:list'),
  get: inv('rec:get'),
  create: inv('rec:create'),
  savePart: inv('rec:savePart'),
  appendScreen: inv('rec:appendScreen'),
  finish: inv('rec:finish'),
  tick: inv('rec:tick'),
  rename: inv('rec:rename'),
  remove: inv('rec:delete'),
  retry: inv('rec:retry'),
  fileUrl: inv('rec:fileUrl'),
  openFolder: inv('rec:openFolder'),
  exportFile: inv('rec:export'),
  copy: inv('clipboard:write'),
  upload: inv('rec:upload'),
  testVps: inv('vps:test'),
  win: { minimize: inv('win:minimize'), close: inv('win:close'), keepOpen: inv('win:keepOpen') },
  openExternal: inv('open:external'),
  downloadModel: inv('local:download'),
  convertDone: inv('convert:done'),
  on: (ch, fn) => {
    if (!['recording:changed', 'nav:open', 'local:progress', 'proc:progress', 'convert:wav', 'nav:record', 'nav:stop', 'win:visible'].includes(ch)) return;
    ipcRenderer.on(ch, (e, payload) => fn(payload));
  },
});

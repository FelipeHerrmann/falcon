// Referência: Electron sem nada nosso. Uma janela e uma WebContentsView por aba.
const { app, BaseWindow, WebContentsView } = require('electron');
const http = require('node:http');
app.setPath('userData', process.env.NAV_USER_DATA);
app.whenReady().then(() => {
  const win = new BaseWindow({ width: 1366, height: 732 }); win.maximize();
  let last;
  const open = (url) => { last?.setVisible(false); last = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } }); win.contentView.addChildView(last); const { width, height } = win.getContentBounds(); last.setBounds({ x: 0, y: 84, width, height: height - 84 }); last.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); last.webContents.loadURL(url).catch(() => {}); };
  open('data:text/html,<title>inicio</title>inicio');
  http.createServer((q, r) => { open(decodeURIComponent(q.url.slice(2))); r.end(); }).listen(Number(process.env.CONTROLE), '127.0.0.1');
});

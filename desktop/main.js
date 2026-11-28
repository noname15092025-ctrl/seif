"use strict";
/* ======================================================================
   SHUT для компьютера (Windows / macOS) — оболочка Electron.
   Внутри — те же файлы сайта (папка www), загружаются локально, без интернета:
   шифрование, фраза и синхронизация работают так же, как на сайте, «ноль знаний».
   Безопасность окна: без Node.js в странице, изоляция контекста, песочница,
   ссылки наружу открываются в обычном браузере, уйти со страницы SHUT нельзя.
   ====================================================================== */
const { app, BrowserWindow, protocol, net, shell, session } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "www");
const ORIGIN = "app://shut";

// Свой адрес app://shut/… — «безопасный» как https: работают WebCrypto, localStorage, запросы к облаку
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

// Одно окно на компьютер: повторный запуск просто показывает уже открытое
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 900, minHeight: 620,
    backgroundColor: "#08080A", title: "SHUT", show: false,
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: !app.isPackaged }
  });
  win.once("ready-to-show", () => win.show());
  // в заголовке окна и на панели задач — просто «SHUT», без «— хранилище» из заголовка страницы
  win.on("page-title-updated", e => e.preventDefault());
  win.loadURL(ORIGIN + "/index.html");

  // ссылки «в новой вкладке» — во внешний браузер, а не новым окном приложения
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  // переходы со страницы SHUT на чужие адреса — тоже во внешний браузер
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(ORIGIN + "/")) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
}

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  // отдаём только файлы из папки www, наружу из неё выйти нельзя
  protocol.handle("app", req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname || "/");
    if (p === "/" || p === "") p = "/index.html";
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  // разрешения: камера (вход по QR, штрихкоды), буфер обмена, уведомления о событиях
  const ALLOWED = new Set(["media", "clipboard-read", "clipboard-sanitized-write", "notifications"]);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ALLOWED.has(perm)));
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

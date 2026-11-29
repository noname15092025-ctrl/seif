"use strict";
/* ======================================================================
   SHUT для компьютера (Windows / macOS) — оболочка Electron.
   Внутри — те же файлы сайта (папка www), загружаются локально, без интернета:
   шифрование, фраза и синхронизация работают так же, как на сайте, «ноль знаний».
   Безопасность окна: без Node.js в странице, изоляция контекста, песочница,
   ссылки наружу открываются в обычном браузере, уйти со страницы SHUT нельзя.
   ====================================================================== */
const { app, BrowserWindow, protocol, net, shell, session, screen } = require("electron");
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
  // окно — почти на весь рабочий стол (но не больше 1600×1000), чтобы сайт не выглядел «увеличенным»
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const W = Math.min(1600, Math.round(wa.width * 0.88)), H = Math.min(1000, Math.round(wa.height * 0.9));
  win = new BrowserWindow({
    width: W, height: H, minWidth: 900, minHeight: 620, center: true,
    backgroundColor: "#08080A", title: "SHUT", show: false,
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    // масштаб 90%: при увеличенном масштабе Windows (125–150%) интерфейс иначе выглядит крупнее, чем в браузере.
    // Ctrl+колесо / Ctrl+«+» / Ctrl+«−» меняют масштаб, Ctrl+0 — сброс.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: !app.isPackaged, zoomFactor: 0.9 }
  });
  win.once("ready-to-show", () => win.show());
  // в заголовке окна и на панели задач — просто «SHUT», без «— хранилище» из заголовка страницы
  win.on("page-title-updated", e => e.preventDefault());
  win.loadURL(ORIGIN + "/index.html");

  // масштаб: Ctrl+колесо, Ctrl+«+»/«−», Ctrl+0 — и запоминаем между запусками
  const fs = require("fs");
  const ZF = path.join(app.getPath("userData"), "zoom.json");
  let zoom = 0.9;
  try { const z = JSON.parse(fs.readFileSync(ZF, "utf8")).zoom; if (z >= 0.5 && z <= 2) zoom = z; } catch (_) {}
  const wc = win.webContents;
  const setZoom = z => {
    zoom = Math.round(Math.min(2, Math.max(0.5, z)) * 10) / 10;
    wc.setZoomFactor(zoom);
    try { fs.writeFileSync(ZF, JSON.stringify({ zoom })); } catch (_) {}
  };
  wc.on("did-finish-load", () => wc.setZoomFactor(zoom));
  wc.on("zoom-changed", (e, dir) => setZoom(zoom + (dir === "in" ? 0.1 : -0.1)));
  wc.on("before-input-event", (e, i) => {
    if (i.type !== "keyDown" || !(i.control || i.meta) || i.alt) return;
    const k = i.key;
    if (k === "=" || k === "+") { e.preventDefault(); setZoom(zoom + 0.1); }
    else if (k === "-" || k === "_") { e.preventDefault(); setZoom(zoom - 0.1); }
    else if (k === "0") { e.preventDefault(); setZoom(0.9); }
  });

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

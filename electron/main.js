const { app, BrowserWindow, shell, ipcMain, screen, dialog } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createLocalMediaHandler } = require("../local-media-api");

// The app was called "Bharat Music Player" before it became SoundAris. Keep using that data
// folder (library, playlists, settings) so nothing is lost after the rename. Must run before
// anything else touches the user-data path.
const LEGACY_USER_DATA = path.join(app.getPath("appData"), "bharat-music-player");
if (fs.existsSync(LEGACY_USER_DATA)) app.setPath("userData", LEGACY_USER_DATA);

const APP_ROOT = path.resolve(__dirname, "..");
// Same port as before the rename: the browser keeps the library per address, so it must not change.
const PREFERRED_PORT = 43821;
const handleLocalMediaApi = createLocalMediaHandler();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

let server = null;
let mainWindow = null;

// ---- Window layout: "full" (opens maximized) or "compact" (small mini-player window) ----
const FULL_MIN = { width: 820, height: 600 };
const COMPACT_MIN = { width: 360, height: 220 };
const COMPACT_DEFAULT = { width: 480, height: 600 };
let windowState = { layout: "full", onTop: false, compactBounds: null };
// Last compact bounds we set ourselves. With display scaling, reading bounds back can be off
// by a pixel; reusing what we set stops the window creeping sideways on every resize.
let lastSetCompact = null;

function setCompactContentBounds(win, b) {
  const rounded = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
  win.setContentBounds(rounded);
  lastSetCompact = rounded;
}

function windowStateFile() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowState() {
  try {
    const saved = JSON.parse(fs.readFileSync(windowStateFile(), "utf8"));
    windowState = {
      layout: saved.layout === "compact" ? "compact" : "full",
      onTop: Boolean(saved.onTop),
      compactBounds: saved.compactBounds || null,
    };
  } catch (e) {
    // First launch or unreadable file: keep defaults.
  }
}

function saveWindowState() {
  try {
    fs.writeFileSync(windowStateFile(), JSON.stringify(windowState));
  } catch (e) {
    // Not critical: the window just opens with defaults next time.
  }
}

function rememberCompactBounds() {
  if (mainWindow && windowState.layout === "compact" && !mainWindow.isFullScreen() && !mainWindow.isMaximized()) {
    const b = mainWindow.getContentBounds();
    // Unchanged since we set it (within display-scaling rounding)? Keep our exact values.
    const same =
      lastSetCompact && ["x", "y", "width", "height"].every((k) => Math.abs(b[k] - lastSetCompact[k]) <= 3);
    windowState.compactBounds = same ? { ...lastSetCompact } : b;
  }
}

// Saved compact position if it is still on a connected screen, else the bottom-right corner.
function compactBounds() {
  const saved = windowState.compactBounds;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const wa = screen.getDisplayMatching(saved).workArea;
    const visible =
      saved.x < wa.x + wa.width - 80 && saved.x + saved.width > wa.x + 80 && saved.y >= wa.y - 10 && saved.y < wa.y + wa.height - 80;
    if (visible) {
      return {
        x: saved.x,
        y: saved.y,
        width: Math.max(COMPACT_MIN.width, saved.width),
        height: Math.max(COMPACT_MIN.height, Math.min(saved.height, wa.height)),
      };
    }
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const height = Math.min(COMPACT_DEFAULT.height, wa.height - 48);
  return {
    x: wa.x + wa.width - COMPACT_DEFAULT.width - 24,
    y: wa.y + wa.height - height - 24,
    width: COMPACT_DEFAULT.width,
    height,
  };
}

function applyLayout(win, mode) {
  if (mode === "compact") {
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
    win.setMinimumSize(COMPACT_MIN.width, COMPACT_MIN.height);
    setCompactContentBounds(win, compactBounds());
    win.setAlwaysOnTop(windowState.onTop, "floating");
  } else {
    rememberCompactBounds();
    win.setAlwaysOnTop(false);
    // Maximize first, then raise the minimum size (raising it on a small window forces an extra resize).
    win.maximize();
    win.setMinimumSize(FULL_MIN.width, FULL_MIN.height);
  }
  windowState.layout = mode;
  saveWindowState();
}

ipcMain.handle("layout:get", () => ({ mode: windowState.layout, onTop: windowState.onTop }));

ipcMain.handle("layout:set", (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || (mode !== "full" && mode !== "compact")) return null;
  applyLayout(win, mode);
  return { mode, width: win.getContentBounds().width };
});

// The page measures how tall the compact player needs to be and asks the window to fit it.
ipcMain.handle("layout:fit", (event, height) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || windowState.layout !== "compact" || win.isFullScreen()) return false;
  const wanted = Math.round(Number(height));
  if (!Number.isFinite(wanted) || wanted <= 0) return false;
  const content = win.getContentBounds();
  // If the user hasn't moved or resized the window since we last set it, use our exact values.
  if (lastSetCompact) {
    const near = (a, b) => Math.abs(a - b) <= 3;
    if (near(content.x, lastSetCompact.x)) content.x = lastSetCompact.x;
    if (near(content.y, lastSetCompact.y)) content.y = lastSetCompact.y;
    if (near(content.width, lastSetCompact.width)) content.width = lastSetCompact.width;
  }
  const frame = win.getBounds().height - win.getContentBounds().height;
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  const h = Math.max(COMPACT_MIN.height, Math.min(wanted, wa.height - frame));
  // Keep the window on screen: if it would run past the bottom, move it up.
  const y = Math.min(content.y, wa.y + wa.height - h);
  setCompactContentBounds(win, { x: content.x, y: Math.max(wa.y + frame, y), width: content.width, height: h });
  windowState.compactBounds = { ...lastSetCompact };
  saveWindowState();
  return true;
});

ipcMain.handle("layout:onTop", (event, on) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  windowState.onTop = Boolean(on);
  if (win && windowState.layout === "compact") win.setAlwaysOnTop(windowState.onTop, "floating");
  saveWindowState();
  return windowState.onTop;
});

// Add Folder in the desktop app: the normal Windows folder dialog. Only the chosen path goes back
// to the page; the songs are then played straight from that folder (nothing is copied).
ipcMain.handle("dialog:pickFolder", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: "Choose a music folder",
    properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

function startLocalServer() {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      if (await handleLocalMediaApi(req, res)) return;

      const reqPath = (req.url || "/").split("?")[0];
      const safeRel = path.normalize(reqPath === "/" ? "/index.html" : reqPath).replace(/^(\.\.[/\\])+/, "");
      const filePath = path.join(APP_ROOT, safeRel);

      if (!filePath.startsWith(APP_ROOT)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      fs.readFile(filePath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(data);
      });
    });

    srv.on("error", () => {
      // Fallback to any available ephemeral port if PREFERRED_PORT is busy
      srv.listen(0, "127.0.0.1", () => resolve(srv));
    });

    srv.listen(PREFERRED_PORT, "127.0.0.1", () => resolve(srv));
  });
}

async function createWindow() {
  // Start the local server and open the window at the same time, so the window appears immediately.
  const serverReady = server ? Promise.resolve(server) : startLocalServer();

  loadWindowState();
  const compact = windowState.layout === "compact";
  const bounds = compact ? compactBounds() : { width: 1260, height: 820 };
  const minSize = compact ? COMPACT_MIN : FULL_MIN;

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: minSize.width,
    minHeight: minSize.height,
    show: false,
    alwaysOnTop: compact && windowState.onTop,
    title: "SoundAris",
    backgroundColor: "#eef2f6",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  // Full layout opens maximized (fills the screen, taskbar stays visible); compact opens as the mini-player.
  if (compact) setCompactContentBounds(mainWindow, bounds);
  else mainWindow.maximize();
  mainWindow.show();

  // F11 toggles true full screen (hides the title bar and taskbar).
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F11" && !input.alt && !input.control && !input.meta) {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on("close", () => {
    rememberCompactBounds();
    saveWindowState();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Open external links (Wikipedia, Google search) in the user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  server = await serverReady;
  if (!mainWindow) return;
  mainWindow.loadURL("http://127.0.0.1:" + server.address().port + "/index.html");
}

// One copy at a time: a second copy would have to use a different port, and the library
// (stored per address) would look empty there. Opening the app again focuses this window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(createWindow);
}

app.on("window-all-closed", () => {
  if (server) {
    server.close();
    server = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

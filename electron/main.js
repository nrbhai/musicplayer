const { app, BrowserWindow, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createLocalMediaHandler } = require("../local-media-api");

const APP_ROOT = path.resolve(__dirname, "..");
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
  ".ico": "image/x-icon",
};

let server = null;
let mainWindow = null;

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
  if (!server) {
    server = await startLocalServer();
  }
  const addr = server.address();
  const baseUrl = "http://127.0.0.1:" + addr.port + "/index.html";

  mainWindow = new BrowserWindow({
    width: 1260,
    height: 820,
    minWidth: 820,
    minHeight: 600,
    title: "Bharat Music Player",
    backgroundColor: "#eef2f6",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external links (Wikipedia, Google search) in the user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.loadURL(baseUrl);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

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

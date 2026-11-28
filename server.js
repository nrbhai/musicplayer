const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { createLocalMediaHandler } = require("./local-media-api");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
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

const server = http.createServer(async (req, res) => {
  if (await handleLocalMediaApi(req, res)) return;

  const reqPath = (req.url || "/").split("?")[0];
  const relPath = path.normalize(reqPath === "/" ? "/index.html" : reqPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, relPath);

  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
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

server.listen(PORT, "0.0.0.0", () => {
  console.log("SoundAris local server running:");
  console.log("  Local:   http://localhost:" + PORT);
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const info of list || []) {
      if (info.family === "IPv4" && !info.internal) {
        console.log("  Network: http://" + info.address + ":" + PORT + "  (for Android on same Wi-Fi)");
      }
    }
  }
  console.log("Press Ctrl+C to stop.");
});

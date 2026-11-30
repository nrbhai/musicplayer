const fs = require("fs");
const path = require("path");
const os = require("os");

const AUDIO_EXTS = new Set([
  ".mp3", ".wav", ".wave", ".flac", ".ogg", ".oga", ".opus",
  ".m4a", ".mp4", ".aac", ".webm", ".aiff", ".aif", ".caf", ".wma", ".3gp", ".amr", ".mka",
]);
const SIDE_EXTS = new Set([".lrc", ".txt", ".m3u", ".m3u8"]);

const MEDIA_MIME = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".wave": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
  ".aiff": "audio/aiff",
  ".aif": "audio/aiff",
  ".lrc": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".m3u": "text/plain; charset=utf-8",
  ".m3u8": "text/plain; charset=utf-8",
};

function createLocalMediaHandler() {
  const allowedRoots = new Set();

  function isLoopback(req) {
    const addr = (req.socket && req.socket.remoteAddress) || "";
    return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
  }

  function sendJson(res, status, obj) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(obj));
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 2 * 1024 * 1024) reject(new Error("Payload too large"));
      });
      req.on("end", () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on("error", reject);
    });
  }

  function isSupportedMediaFile(name) {
    if (!name || name.startsWith("._") || name === ".DS_Store") return false;
    const lower = name.toLowerCase();
    if (lower.endsWith(".story.json")) return true;
    const ext = path.extname(lower);
    return AUDIO_EXTS.has(ext) || SIDE_EXTS.has(ext);
  }

  function scanDirectory(rootReal, currentDir, depth, results) {
    if (depth > 8) return;
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (_err) {
      return;
    }
    for (const ent of entries) {
      const fullPath = path.join(currentDir, ent.name);
      if (ent.isDirectory()) {
        if (!ent.name.startsWith(".")) {
          scanDirectory(rootReal, fullPath, depth + 1, results);
        }
      } else if (ent.isFile() && isSupportedMediaFile(ent.name)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size === 0) continue;
          const rel = path.relative(rootReal, fullPath);
          const parentFolder = path.basename(path.dirname(fullPath));
          results.push({
            name: ent.name,
            rel,
            folderName: parentFolder,
            size: stat.size,
            isAudio: AUDIO_EXTS.has(path.extname(ent.name).toLowerCase()),
            url:
              "/api/local-file?root=" +
              encodeURIComponent(rootReal) +
              "&rel=" +
              encodeURIComponent(rel),
          });
        } catch (_err) {}
      }
    }
  }

  function resolveAuthorizedPath(rootParam, relParam) {
    if (!rootParam || !relParam) return null;
    let rootReal;
    try {
      rootReal = fs.realpathSync(rootParam);
    } catch (_err) {
      return null;
    }
    if (!allowedRoots.has(rootReal)) return null;
    const target = path.resolve(rootReal, relParam);
    if (target !== rootReal && !target.startsWith(rootReal + path.sep)) return null;
    return { rootReal, target };
  }

  return async function handleLocalMediaApi(req, res) {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (!reqUrl.pathname.startsWith("/api/local-")) return false;

    if (!isLoopback(req)) {
      sendJson(res, 403, { error: "Local PC folder access is restricted to localhost." });
      return true;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/local-folders") {
      const home = os.homedir();
      const candidates = [
        path.join(home, "Music"),
        path.join(home, "Downloads"),
        path.join(home, "Desktop"),
      ];
      const folders = candidates.filter((p) => {
        try {
          return fs.statSync(p).isDirectory();
        } catch (_e) {
          return false;
        }
      });
      sendJson(res, 200, { home, folders });
      return true;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/local-scan") {
      try {
        const body = await readJsonBody(req);
        // Windows "Copy as path" wraps the path in quotes
        let dirInput = String(body.dir || "").trim().replace(/^["']+|["']+$/g, "").trim();
        if (!dirInput) {
          sendJson(res, 400, { error: "Folder path is required" });
          return true;
        }
        if (dirInput.startsWith("~")) {
          dirInput = path.join(os.homedir(), dirInput.slice(1));
        }
        const rootReal = fs.realpathSync(dirInput);
        const stat = fs.statSync(rootReal);
        if (!stat.isDirectory()) {
          sendJson(res, 400, { error: "Path is not a directory" });
          return true;
        }
        allowedRoots.add(rootReal);
        const files = [];
        scanDirectory(rootReal, rootReal, 0, files);
        sendJson(res, 200, { root: rootReal, folderName: path.basename(rootReal), files });
      } catch (err) {
        sendJson(res, 400, { error: err && err.message ? err.message : "Could not read folder" });
      }
      return true;
    }

    if (req.method === "GET" && reqUrl.pathname === "/api/local-file") {
      const resolved = resolveAuthorizedPath(
        reqUrl.searchParams.get("root"),
        reqUrl.searchParams.get("rel")
      );
      if (!resolved) {
        res.writeHead(403);
        res.end("Forbidden");
        return true;
      }
      let targetReal;
      try {
        targetReal = fs.realpathSync(resolved.target);
        if (!targetReal.startsWith(resolved.rootReal + path.sep)) {
          res.writeHead(403);
          res.end("Forbidden");
          return true;
        }
      } catch (_err) {
        res.writeHead(404);
        res.end("Not found");
        return true;
      }

      if (!isSupportedMediaFile(path.basename(targetReal))) {
        res.writeHead(403);
        res.end("Unsupported file type");
        return true;
      }

      const stat = fs.statSync(targetReal);
      const lower = targetReal.toLowerCase();
      const mime = lower.endsWith(".story.json")
        ? "application/json; charset=utf-8"
        : MEDIA_MIME[path.extname(lower)] || "application/octet-stream";

      const rangeHeader = req.headers.range;
      if (rangeHeader && rangeHeader.startsWith("bytes=")) {
        const parts = rangeHeader.replace("bytes=", "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? Math.min(stat.size - 1, parseInt(parts[1], 10)) : stat.size - 1;
        if (!Number.isFinite(start) || start < 0 || start >= stat.size || end < start) {
          res.writeHead(416, { "Content-Range": "bytes */" + stat.size });
          res.end();
          return true;
        }
        res.writeHead(206, {
          "Content-Range": "bytes " + start + "-" + end + "/" + stat.size,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
          "Content-Type": mime,
        });
        fs.createReadStream(targetReal, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          "Accept-Ranges": "bytes",
          "Content-Length": stat.size,
          "Content-Type": mime,
        });
        fs.createReadStream(targetReal).pipe(res);
      }
      return true;
    }

    if (req.method === "POST" && reqUrl.pathname === "/api/local-save") {
      try {
        const body = await readJsonBody(req);
        const resolved = resolveAuthorizedPath(body.root, body.rel);
        if (!resolved || typeof body.content !== "string") {
          sendJson(res, 403, { error: "Unauthorized save target" });
          return true;
        }
        const lower = resolved.target.toLowerCase();
        if (
          !lower.endsWith(".lrc") &&
          !lower.endsWith(".txt") &&
          !lower.endsWith(".story.json") &&
          !lower.endsWith(".m3u8")
        ) {
          sendJson(res, 403, { error: "Only lyrics, story, and playlist files can be saved" });
          return true;
        }
        fs.mkdirSync(path.dirname(resolved.target), { recursive: true });
        fs.writeFileSync(resolved.target, body.content, "utf8");
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 400, { error: err && err.message ? err.message : "Failed to save" });
      }
      return true;
    }

    sendJson(res, 404, { error: "Unknown endpoint" });
    return true;
  };
}

module.exports = { createLocalMediaHandler };

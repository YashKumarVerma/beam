#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import dgram from "node:dgram";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log(`Usage: beam-qr [FOLDER] [--port N] [--dir PATH] [--no-open]

  FOLDER       also offer this folder's files for download (e.g. "beam-qr ." for the current folder)
  --port N     port to listen on (default 4321, or PORT env; moves up if taken)
  --dir PATH   where dropped files are stored (default: system temp dir)
  --no-open    don't open the browser
  HOST env     address the QR codes point at (default: auto-detected LAN IP)`);
  process.exit(0);
}
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const VALUE_FLAGS = new Set(["--port", "--dir"]);
let positional;
for (let i = 0; i < args.length; i++) {
  if (VALUE_FLAGS.has(args[i])) i++;
  else if (!args[i].startsWith("-")) {
    positional = args[i];
    break;
  }
}

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const UPLOADS = path.resolve(flag("--dir") || process.env.BEAM_DIR || path.join(os.tmpdir(), "beam"));
const START_PORT = Number(flag("--port") || process.env.PORT || 4321);
const IMAGES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".bmp": "image/bmp" };
const FOLDER = positional ? path.resolve(positional) : null;
const FOLDER_LIMIT = 1000;
const SECRET = crypto.randomBytes(32);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.error(`UI not built: ${DIST} is missing. Run "npm run build" first.`);
  process.exit(1);
}
if (FOLDER && !fs.statSync(FOLDER, { throwIfNoEntry: false })?.isDirectory()) {
  console.error(`Not a folder: ${FOLDER}`);
  process.exit(1);
}
fs.mkdirSync(UPLOADS, { recursive: true });

const fallbackIp = () =>
  Object.values(os.networkInterfaces()).flat()
    .find((i) => i.family === "IPv4" && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address))?.address ?? "127.0.0.1";

const lanIp = () =>
  process.env.HOST
    ? Promise.resolve(process.env.HOST)
    : new Promise((resolve) => {
        const s = dgram.createSocket("udp4");
        s.on("error", () => resolve(fallbackIp()));
        s.connect(1, "10.255.255.255", (err) => {
          resolve(err ? fallbackIp() : s.address().address);
          s.close();
        });
      });

const isLocal = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
const json = (res, code, body) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));

const describe = (id, name, file, source) => {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (!st?.isFile()) return null;
  return { id, name, size: st.size, image: path.extname(name).toLowerCase() in IMAGES, time: st.mtime.toISOString(), source, file };
};

const folderFiles = () => {
  if (!FOLDER) return [];
  let entries;
  try {
    entries = fs.readdirSync(FOLDER, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .slice(0, FOLDER_LIMIT)
    .map((name) => describe(crypto.createHmac("sha256", SECRET).update(name).digest("base64url").slice(0, 11), name, path.join(FOLDER, name), "folder"))
    .filter(Boolean);
};

const lookupUpload = (id) => {
  if (!/^[\w-]{11}$/.test(id)) return null;
  const dir = path.join(UPLOADS, id);
  let name;
  try {
    name = fs.readdirSync(dir)[0];
  } catch {
    return null;
  }
  return name ? describe(id, name, path.join(dir, name), "upload") : null;
};

const lookup = (id) => (/^[\w-]{11}$/.test(id) ? lookupUpload(id) ?? folderFiles().find((f) => f.id === id) ?? null : null);
const pub = ({ file, ...it }) => it;

const sendFile = (req, res, it, headers) => {
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  let start = 0, end = it.size - 1, code = 200;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, it.size - Number(range[2]));
    end = range[1] && range[2] ? Math.min(Number(range[2]), end) : end;
    if (start > end) return res.writeHead(416, { "Content-Range": `bytes */${it.size}` }).end();
    code = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${it.size}`;
  }
  res.writeHead(code, { ...headers, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(it.file, { start, end }).pipe(res);
};

const routes = async (req, res, base) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;

  if (p === "/api/info" && isLocal(req)) return json(res, 200, { base, folder: FOLDER && (path.basename(FOLDER) || FOLDER) });

  if (p.startsWith("/f/")) {
    const it = lookup(p.slice(3));
    if (!it) return res.writeHead(404).end("not found");
    return sendFile(req, res, it, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(it.name)}`,
    });
  }

  if (!isLocal(req)) return res.writeHead(404).end();

  if (req.method === "GET" && p === "/api/files") {
    const uploads = fs.readdirSync(UPLOADS).map(lookupUpload).filter(Boolean).sort((a, b) => b.time.localeCompare(a.time));
    return json(res, 200, [...uploads, ...folderFiles()].map(pub));
  }

  if (req.method === "POST" && p === "/api/upload") {
    let name = "file";
    try {
      name = path.basename(decodeURIComponent(req.headers["x-filename"] || "file")).replace(/^\.+/, "") || "file";
    } catch {}
    const id = crypto.randomBytes(8).toString("base64url");
    const dir = path.join(UPLOADS, id);
    fs.mkdirSync(dir);
    try {
      await pipeline(req, fs.createWriteStream(path.join(dir, name)));
    } catch {
      fs.rmSync(dir, { recursive: true, force: true });
      return json(res, 400, { error: "upload interrupted" });
    }
    return json(res, 201, pub(lookupUpload(id)));
  }

  if (req.method === "DELETE" && p.startsWith("/api/files/")) {
    const it = lookupUpload(p.slice(11));
    if (it) fs.rmSync(path.dirname(it.file), { recursive: true, force: true });
    return json(res, 200, {});
  }

  if (p.startsWith("/t/")) {
    const it = lookup(p.slice(3));
    if (!it?.image) return res.writeHead(404).end();
    return sendFile(req, res, it, { "Content-Type": IMAGES[path.extname(it.name).toLowerCase()], "X-Content-Type-Options": "nosniff" });
  }

  const file = path.join(DIST, path.normalize(p === "/" ? "/index.html" : p));
  const target = file.startsWith(DIST + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(DIST, "index.html");
  res.writeHead(200, { "Content-Type": MIME[path.extname(target)] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
};

const open = (url) => {
  const [cmd, ...rest] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"];
  const child = spawn(cmd, [...rest, url], { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
};

const listen = (server, port, tries = 10) =>
  new Promise((resolve, reject) => {
    server.once("error", (err) => (err.code === "EADDRINUSE" && tries > 1 ? listen(server, port + 1, tries - 1).then(resolve, reject) : reject(err)));
    server.listen(port, "0.0.0.0", () => resolve(server.address().port));
  });

const ip = await lanIp();
let base = "";
const server = http.createServer((req, res) =>
  routes(req, res, base).catch((err) => {
    console.error(err);
    if (!res.headersSent) json(res, 500, { error: "internal error" });
  }),
);
const port = await listen(server, START_PORT);
base = `http://${ip}:${port}`;
const local = `http://localhost:${port}`;
const count = FOLDER ? folderFiles().length : 0;
const shared = FOLDER ? `\n  Folder   ${FOLDER} (${count} file${count === 1 ? "" : "s"})` : "";
console.log(`\n  Beam is running\n\n  Laptop   ${local}\n  Phones   ${base}  (same Wi-Fi)${shared}\n  Drops    ${UPLOADS}\n\n  Ctrl+C to stop\n`);
if (!args.includes("--no-open")) open(local);

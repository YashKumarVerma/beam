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
  console.log(`Usage: beam-qr [--port N] [--dir PATH] [--no-open]

  --port N     port to listen on (default 4321, or PORT env)
  --dir PATH   where shared files are stored (default: system temp dir)
  --no-open    don't open the browser
  HOST env     address the QR codes point at (default: auto-detected LAN IP)`);
  process.exit(0);
}
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const UPLOADS = path.resolve(flag("--dir") || process.env.BEAM_DIR || path.join(os.tmpdir(), "beam"));
const START_PORT = Number(flag("--port") || process.env.PORT || 4321);
const IMAGES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".bmp": "image/bmp" };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.error(`UI not built: ${DIST} is missing. Run "npm run build" first.`);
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

const lookup = (id) => {
  if (!/^[\w-]{11}$/.test(id)) return null;
  const dir = path.join(UPLOADS, id);
  let name;
  try {
    name = fs.readdirSync(dir)[0];
  } catch {
    return null;
  }
  if (!name) return null;
  const file = path.join(dir, name);
  const st = fs.statSync(file);
  return { id, name, size: st.size, image: path.extname(name).toLowerCase() in IMAGES, time: st.mtime.toISOString(), file };
};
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

  if (p === "/api/info") return json(res, 200, { base });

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
    const items = fs.readdirSync(UPLOADS).map(lookup).filter(Boolean).map(pub);
    return json(res, 200, items.sort((a, b) => b.time.localeCompare(a.time)));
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
    return json(res, 201, pub(lookup(id)));
  }

  if (req.method === "DELETE" && p.startsWith("/api/files/")) {
    const it = lookup(p.slice(11));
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
console.log(`\n  Beam is running\n\n  Laptop   ${local}\n  Phones   ${base}  (same Wi-Fi)\n  Files    ${UPLOADS}\n\n  Ctrl+C to stop\n`);
if (!args.includes("--no-open")) open(local);

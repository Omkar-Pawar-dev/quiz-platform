import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.join(__dirname, "webrtc-swarm.html");
const port = Number(process.env.SWARM_PORT || 5174);

const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/index.html" || req.url?.startsWith("/?")) {
    const html = fs.readFileSync(htmlPath, "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(port, "127.0.0.1", () => {
  console.log(`WebRTC Swarm Harness running at http://localhost:${port}/`);
  console.log(
    `Start your dev server with: $env:CORS_ORIGIN="http://localhost:5173,http://localhost:${port}"; npm run dev`
  );
});

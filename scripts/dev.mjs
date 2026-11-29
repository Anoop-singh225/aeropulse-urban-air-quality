import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import airAssistantHandler from '../netlify/functions/air-assistant.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const port = Number(process.env.PORT || 4600);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function securityHeaders(reqPath, ext) {
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  };
  headers['Cache-Control'] = reqPath.startsWith('/assets/')
    ? 'public, max-age=31536000, immutable'
    : 'no-cache, no-store, must-revalidate';
  return headers;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
  const reqPath = decodeURIComponent(url.pathname);

  if (reqPath === '/api/air-assistant') {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const bodyBuf = Buffer.concat(chunks);
    const webReq = new Request(url.toString(), {
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : bodyBuf
    });
    const webRes = await airAssistantHandler(webReq, { ip: req.socket.remoteAddress || '127.0.0.1' });
    const outHeaders = {};
    webRes.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    res.writeHead(webRes.status, outHeaders);
    res.end(Buffer.from(await webRes.arrayBuffer()));
    return;
  }

  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const candidate = path.resolve(distDir, `.${normalized}`);
  if (candidate !== distDir && !candidate.startsWith(distDir + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  const target = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
    ? candidate
    : path.join(distDir, 'index.html');

  if (!fs.existsSync(target)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('dist/ not built yet. Run npm run build first.');
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, securityHeaders(normalized, ext));
  fs.createReadStream(target).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`AeroPulse preview server listening at http://127.0.0.1:${port}`);
});

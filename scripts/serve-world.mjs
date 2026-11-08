import http from 'node:http';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../sites/d4da-com/', import.meta.url));
const port = Number(process.env.PORT || 8765);
const firebase = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'));
const world = firebase.hosting.find(entry => entry.target === 'world');
const workerHeaders = world.headers.filter(rule => rule.headers.some(header => header.key === 'Service-Worker-Allowed'));
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2', '.wasm':'application/wasm' };
const routes = new Set(['/', '/about/', '/research/', '/systems/', '/infra/']);
const server = http.createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    for (const rule of workerHeaders) {
      if (rule.source === pathname) for (const header of rule.headers) response.setHeader(header.key, header.value);
    }
    let file = routes.has(pathname.endsWith('/') ? pathname : pathname + '/') ? path.join(root, 'index.html') : path.resolve(root, '.' + pathname);
    if (!file.startsWith(root)) { response.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const bytes = await readFile(file);
    response.writeHead(200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store'});
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500, {'Content-Type':'text/plain'}).end('Local asset unavailable');
  }
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log(`D4DA local server ready at http://127.0.0.1:${server.address().port}/ (pid ${process.pid})`));

import { createServer } from 'node:http';
import { roomSourceMiddleware } from './room-source.ts';
import { createRoomNetworkHandler } from './room-network.mjs';
import { createReleaseReceiptHandler } from './release-receipts.mjs';
import { createReleaseStore } from './release-store.mjs';
import { createReleaseVintageHandler } from './release-vintages.mjs';

const port = Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535');

const store = createReleaseStore();
const network = createRoomNetworkHandler();
const receipts = createReleaseReceiptHandler({ store });
const vintages = createReleaseVintageHandler({ store });
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  receipts(req, res, () => vintages(req, res, () => network(req, res, () => roomSourceMiddleware(req, res, () => {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'Unknown public source' }));
  }))));
});
server.requestTimeout = 20000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;
server.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ service: 'd4da-room-source', port })));
process.once('SIGTERM', () => server.close());

import http from 'node:http';
import { PORT, WEB_DIR } from './config.mjs';
import { getDb, closeDb } from './db.mjs';
import { seedDatabase } from './seed.mjs';
import { SyncHub } from './syncHub.mjs';
import { handleApiRequest } from './routes.mjs';
import { serveStaticAsset } from './static.mjs';

export function createAppServer({ dbPath } = {}) {
  const db = getDb(dbPath);
  seedDatabase(db);
  const syncHub = new SyncHub();

  const server = http.createServer(async (req, res) => {
    const host = req.headers.host || `localhost:${PORT}`;
    const urlObj = new URL(req.url || '/', `http://${host}`);

    // CORS headers for local dev / mobile clients
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, X-Audio-Quality, X-Audio-Codec-Label');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (urlObj.pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, urlObj, { db, syncHub });
      return;
    }

    const served = serveStaticAsset(req, res, WEB_DIR, urlObj.pathname);
    if (!served) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    }
  });

  return { server, db, syncHub };
}

// Start server when executed directly
if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
  const { server } = createAppServer();
  server.listen(PORT, () => {
    console.log(`\n  🎵 Wow Music running at http://localhost:${PORT}`);
    console.log(`  Demo login: demo@wowmusic.app / Password123!\n`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

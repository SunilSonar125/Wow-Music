/**
 * Real-time playback state sync hub using Server-Sent Events (SSE).
 * In production, replace in-memory Map with Redis Pub/Sub so sync fans out
 * horizontally across all API nodes.
 */
export class SyncHub {
  constructor() {
    /** @type {Map<string, Set<{res: import('node:http').ServerResponse, deviceId: string}>>} */
    this.clients = new Map();
  }

  subscribe(userId, res, deviceId = 'web-player') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    const entry = { res, deviceId };
    if (!this.clients.has(userId)) {
      this.clients.set(userId, new Set());
    }
    this.clients.get(userId).add(entry);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    const cleanup = () => {
      clearInterval(heartbeat);
      const set = this.clients.get(userId);
      if (set) {
        set.delete(entry);
        if (set.size === 0) this.clients.delete(userId);
      }
    };

    res.on('close', cleanup);
    res.on('error', cleanup);
    return cleanup;
  }

  broadcast(userId, eventName, payload, excludeDeviceId = null) {
    const set = this.clients.get(userId);
    if (!set || set.size === 0) return;
    const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const entry of set) {
      if (excludeDeviceId && entry.deviceId === excludeDeviceId) continue;
      try {
        entry.res.write(message);
      } catch {
        // Broken pipe will be removed on close/error
      }
    }
  }

  getActiveDeviceCount(userId) {
    return this.clients.get(userId)?.size ?? 0;
  }
}

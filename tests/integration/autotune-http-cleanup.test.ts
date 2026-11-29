import { createServer } from 'node:http';
import { createServer as createRawServer } from 'node:net';
import type { Socket } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { runCondition } from '../../src/autotune/benchmark.js';

describe('autotune HTTP cleanup', () => {
  it('rejects an out-of-range HTTP status and closes the socket', async () => {
    const sockets = new Set<Socket>();
    const server = createRawServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.once('data', () => socket.end('HTTP/1.1 600 Invalid Status\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'));
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      await expect(runCondition({
        url: `http://127.0.0.1:${address.port}`, model: 'mock', dimensions: 2, threads: 1,
        inputs: ['synthetic'], batchSize: 1, concurrency: 1, deadline: Date.now() + 5000,
        lock: async () => ({ release: async () => {} }),
      })).rejects.toThrow('status outside');
      await vi.waitFor(() => expect(sockets.size).toBe(0), { timeout: 1000, interval: 10 });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects promptly when the connection closes before an HTTP response', async () => {
    const server = createRawServer((socket) => socket.once('data', () => socket.destroy()));
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      const started = Date.now();
      await expect(runCondition({
        url: `http://127.0.0.1:${address.port}`, model: 'mock', dimensions: 2, threads: 1,
        inputs: ['synthetic'], batchSize: 1, concurrency: 1, deadline: Date.now() + 5000,
        lock: async () => ({ release: async () => {} }),
      })).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(1500);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.each([503, 302])('closes an unfinished HTTP %i response before returning', async (status) => {
    const sockets = new Set<Socket>();
    const server = createServer((_req, res) => {
      res.writeHead(status, status === 302 ? { location: 'http://127.0.0.1:1/' } : {});
      res.flushHeaders();
    });
    server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    const release = vi.fn(async () => {});
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      await expect(runCondition({
        url: `http://127.0.0.1:${address.port}`, model: 'mock', dimensions: 2, threads: 1,
        inputs: ['synthetic'], batchSize: 1, concurrency: 1, deadline: Date.now() + 5000,
        lock: async () => ({ release }),
      })).rejects.toThrow();
      await vi.waitFor(() => expect(sockets.size).toBe(0), { timeout: 1000, interval: 10 });
      expect(release).toHaveBeenCalledOnce();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.each(['deadline', 'parallel-failure'] as const)('closes in-flight bodies on %s', async (mode) => {
    const sockets = new Set<Socket>();
    let embeds = 0;
    const pending: Array<import('node:http').ServerResponse> = [];
    const release = vi.fn(async () => {});
    const server = createServer((req, res) => {
      if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'mock', size: 100 }] })); return; }
      if (req.url === '/api/ps') { res.end(JSON.stringify({ models: [{ name: 'mock', size: 100, size_vram: 0 }] })); return; }
      embeds++;
      pending.push(res);
      if (mode === 'deadline') {
        res.writeHead(200); res.write('{"model":');
      } else if (pending.length === 2) {
        pending[0]?.writeHead(503).flushHeaders();
        pending[1]?.writeHead(200).write('{"model":');
      }
    });
    server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('missing address');
      const started = Date.now();
      await expect(runCondition({
        url: `http://127.0.0.1:${address.port}`, model: 'mock', dimensions: 2, threads: 1,
        inputs: ['one', 'two'], batchSize: 1, concurrency: mode === 'deadline' ? 1 : 2,
        deadline: Date.now() + (mode === 'deadline' ? 500 : 5000),
        lock: async () => ({ release }),
      })).rejects.toThrow(mode === 'parallel-failure' ? 'Ollama HTTP 503' : undefined);
      if (mode === 'parallel-failure') expect(Date.now() - started).toBeLessThan(2500);
      expect(embeds).toBe(mode === 'deadline' ? 1 : 2);
      await vi.waitFor(() => expect(sockets.size).toBe(0), { timeout: 1500, interval: 10 });
      expect(release).toHaveBeenCalledOnce();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

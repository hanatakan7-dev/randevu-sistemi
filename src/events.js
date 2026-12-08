import { EventEmitter } from 'node:events';

// Bir değişiklik olunca açık müşteri sayfaları (saat listesi, "Randevum") ve personel panelleri haberdar edilir.
export const bus = new EventEmitter();
bus.setMaxListeners(1000);

export function changed(kind = 'change', data = {}) {
  bus.emit('change', { kind, ...data });
}

/** Fastify isteğini SSE akışına çevirir. send(event, data) ve onClose döner. */
export function openStream(request, reply) {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const send = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const hb = setInterval(() => !res.writableEnded && res.write(': ping\n\n'), 20_000);
  const closers = [];
  request.raw.on('close', () => {
    clearInterval(hb);
    closers.forEach((f) => f());
  });
  return { send, onClose: (f) => closers.push(f), end: () => res.end() };
}

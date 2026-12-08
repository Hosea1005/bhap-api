import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Konteks per-request yang bisa dibaca lapisan mana pun tanpa diteruskan
 * lewat parameter -- saat ini hanya traceId.
 *
 * Dipakai supaya event yang dicatat di outbox membawa traceId request yang
 * memicunya. Dengan begitu satu traceId bisa diikuti di Grafana dari request
 * bhap-api sampai email terkirim oleh notification-service.
 */
const storage = new AsyncLocalStorage();

/** Middleware Express: dipasang SESUDAH requestLogger (yang mengisi req.id). */
function requestContextMiddleware(req, res, next) {
  storage.run({ traceId: req.id }, next);
}

/** traceId request yang sedang berjalan, atau null di luar request. */
function currentTraceId() {
  return storage.getStore()?.traceId ?? null;
}

export { requestContextMiddleware, currentTraceId };

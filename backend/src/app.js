import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { ApiError, handleErrors, sendSuccess } from './http/responses.js';

export function createApp({ allowedOrigins = [], checkDatabase, routes, logger = console } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_request, response, next) => {
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.set('X-Request-Id', requestId);
    response.vary('Origin');
    next();
  });
  app.use(helmet());

  const origins = new Set(allowedOrigins);
  app.use(cors({
    origin(origin, callback) {
      if (origin === undefined) return callback(null, false);
      if (origins.has(origin)) return callback(null, origin);
      callback(new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.'));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    exposedHeaders: ['X-Request-Id']
  }));

  app.get('/api/v1/health', (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });
  app.get('/api/v1/ready', async (_request, response) => {
    response.set('Cache-Control', 'no-store');
    try {
      if (!checkDatabase) throw new Error('Readiness probe is unavailable.');
      await checkDatabase();
    } catch {
      throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Database is unavailable.');
    }
    sendSuccess(response, { status: 'ready' });
  });

  app.use('/api/v1', express.json({ limit: '1mb' }));
  if (routes) app.use('/api/v1', routes);
  app.use((_request, _response, next) => {
    next(new ApiError(404, 'NOT_FOUND', 'Route not found.'));
  });
  app.use(handleErrors(logger));

  return app;
}

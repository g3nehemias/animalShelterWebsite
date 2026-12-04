import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { ApiError, sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import { favoritesQuery } from './animal-input.js';
import { animalNotFound, lockAnimal, visibleAnimal } from './animals.js';
import { requirePermission } from './authorization.js';
import { createBrowserSecurity, requireAuthentication } from './sessions.js';
import { minute } from './tokens.js';

const text = (max) => z.string().trim().min(1).max(max).refine((value) => !value.includes('\u0000'));
const inquiry = z.strictObject({
  name: text(100),
  email: z.string().trim().pipe(z.email().max(255)),
  message: text(2000),
  animalId: z.number().int().positive().max(2147483647).optional()
});
const inboxFields = {
  id: true, name: true, email: true, message: true, createdAt: true,
  animal: { select: { id: true, name: true } }
};

export function createContactRoutes({ db, config, clock = () => new Date() }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const limitSubmissions = rateLimit({
    windowMs: 15 * minute, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (request) => ipKeyGenerator(request.socket.remoteAddress),
    handler: (_request, _response, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many inquiries. Try again later.'))
  });

  router.use(['/inquiries', '/staff/inquiries'], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/inquiries', browser.requireCsrf, limitSubmissions, validate({ body: inquiry }), async (_request, response) => {
    const { body } = response.locals.input;
    await db.$transaction(async (tx) => {
      if (body.animalId !== undefined) {
        await lockAnimal(tx, body.animalId);
        const animal = await tx.animal.findUnique({ where: { id: body.animalId, ...visibleAnimal }, select: { id: true } });
        if (!animal) throw animalNotFound();
      }
      await tx.contactInquiry.create({ data: body, select: { id: true } });
    });
    sendSuccess(response, {}, 201);
  });

  router.get('/staff/inquiries', requireAuthentication(db, browser, clock), requirePermission('shelter:operate'),
    validate({ query: favoritesQuery }), async (_request, response) => {
      const { page, limit } = response.locals.input.query;
      const [items, total] = await db.$transaction([
        db.contactInquiry.findMany({ select: inboxFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit, take: limit }),
        db.contactInquiry.count()
      ], { isolationLevel: 'RepeatableRead' });
      sendSuccess(response, { items, total, page, limit });
    });

  return router;
}

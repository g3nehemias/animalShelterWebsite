import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { ApiError, sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import {
  emailRequest, employeeCreate, employeePatch, login, profilePatch, registration, tokenConfirmation, userIdParams, userList
} from './account-input.js';
import { createAuthentication } from './authentication.js';
import { requirePermission } from './authorization.js';
import { createBrowserSecurity, refreshSession, requireAuthentication } from './sessions.js';
import { activationPurpose, minute, resetPurpose } from './tokens.js';
import { createUsers } from './users.js';

function ipLimit(limit) {
  return rateLimit({
    windowMs: 15 * minute, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    keyGenerator: (request) => ipKeyGenerator(request.socket.remoteAddress),
    handler: (_request, _response, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again later.'))
  });
}

export function createAccountRoutes({ db, config, mailer, clock = () => new Date(), logger = console }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const { requireCsrf } = browser;
  const requireUser = requireAuthentication(db, browser, clock);
  const requireAdmin = requirePermission('internal-users:manage');
  const auth = createAuthentication({ db, mailer, clock });
  const users = createUsers({ db, mailer, clock, activationLifetime: config.activationLifetime });
  const emailLimit = ipLimit(8);
  const profileLimit = ipLimit(40);

  router.use(['/auth', '/me', '/staff/users'], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.use('/auth', ipLimit(40));
  router.get('/auth/csrf', (request, response) => sendSuccess(response, { csrfToken: browser.csrfToken(request, response) }));
  router.post('/auth/register', requireCsrf, validate({ body: registration }), async (_request, response) => {
    const user = await auth.register(response.locals.input.body);
    sendSuccess(response, { user }, 201);
  });
  router.post('/auth/login', requireCsrf, validate({ body: login }), async (request, response) => {
    const { profile, token } = await auth.login(response.locals.input.body, browser.sessionId(request));
    browser.setSession(response, token);
    sendSuccess(response, { user: profile });
  });
  router.post('/auth/logout', requireCsrf, async (request, response) => {
    const idHash = browser.sessionId(request);
    if (idHash) await db.session.deleteMany({ where: { idHash } });
    browser.clearSession(response);
    sendSuccess(response, {});
  });
  router.post('/auth/session/activity', requireCsrf, requireUser, async (_request, response) => {
    await refreshSession(db, response.locals.auth.idHash, clock());
    sendSuccess(response, {});
  });
  router.post('/auth/password-reset/request', requireCsrf, emailLimit, validate({ body: emailRequest }), (_request, response) => {
    sendSuccess(response, {}, 202);
    // Keep database lookup and mail latency off the public response path.
    auth.requestReset(response.locals.input.body.email).catch(() => logger.error({ event: 'password_reset_request_failed' }));
  });
  router.post('/auth/password-reset/confirm', requireCsrf, emailLimit, validate({ body: tokenConfirmation }), async (_request, response) => {
    await auth.confirmToken(response.locals.input.body, resetPurpose);
    browser.clearSession(response);
    sendSuccess(response, {});
  });
  router.post('/auth/activation/confirm', requireCsrf, emailLimit, validate({ body: tokenConfirmation }), async (_request, response) => {
    await auth.confirmToken(response.locals.input.body, activationPurpose);
    sendSuccess(response, {});
  });

  router.get('/me', requireUser, (_request, response) => sendSuccess(response, { user: response.locals.auth.user }));
  router.patch('/me', requireCsrf, requireUser, profileLimit, validate({ body: profilePatch }), async (_request, response) => {
    const user = await users.updateProfile(response.locals.auth, response.locals.input.body);
    sendSuccess(response, { user });
  });

  router.get('/staff/users', requireUser, requireAdmin, validate({ query: userList }), async (_request, response) => {
    sendSuccess(response, await users.list(response.locals.input.query));
  });
  router.post('/staff/users', requireCsrf, requireUser, requireAdmin, emailLimit, validate({ body: employeeCreate }), async (_request, response) => {
    sendSuccess(response, await users.provision(response.locals.auth, response.locals.input.body), 201);
  });
  router.get('/staff/users/:userId', requireUser, requireAdmin, validate({ params: userIdParams }), async (_request, response) => {
    sendSuccess(response, { user: await users.get(response.locals.input.params.userId) });
  });
  router.patch('/staff/users/:userId', requireCsrf, requireUser, requireAdmin, validate({ params: userIdParams, body: employeePatch }),
    async (_request, response) => {
      const { params, body } = response.locals.input;
      sendSuccess(response, { user: await users.update(response.locals.auth, params.userId, body) });
    });
  router.post('/staff/users/:userId/activation/resend', requireCsrf, requireUser, requireAdmin, emailLimit, validate({ params: userIdParams }),
    async (_request, response) => {
      sendSuccess(response, await users.resend(response.locals.auth, response.locals.input.params.userId), 202);
    });

  return router;
}

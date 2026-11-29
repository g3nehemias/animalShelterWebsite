import { timingSafeEqual, createHmac } from 'node:crypto';
import { ApiError } from '../http/responses.js';
import { safeUser } from './account-store.js';
import { authenticationRequired, isUsableAccount } from './authorization.js';
import { digest, hour, minute, newToken } from './tokens.js';

const idleLifetime = 30 * minute;
const maxLifetime = 24 * hour;
const csrfLifetime = 30 * minute;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

function readCookie(request, name) {
  const matches = (request.headers.cookie ?? '').split(';').map((value) => value.trim())
    .filter((value) => value.startsWith(name + '='));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(name.length + 1);
  if (tokenPattern.test(value)) return value;
}

export function sessionCookieOptions(production) {
  return { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
}

export function createBrowserSecurity({ production, csrfSecret, allowedOrigins }) {
  const sessionName = production ? '__Host-asms_session' : 'asms_session';
  const csrfName = production ? '__Host-asms_csrf' : 'asms_csrf';
  const cookieOptions = sessionCookieOptions(production);
  const origins = new Set(allowedOrigins);
  const sessionId = (request) => {
    const token = readCookie(request, sessionName);
    return token && digest(token);
  };
  const sign = (request, nonce, expires) => createHmac('sha256', csrfSecret)
    .update(['asms-csrf-v1', nonce, sessionId(request) ?? 'anonymous', expires].join(':')).digest('base64url');

  return {
    sessionId,
    setSession(response, token) {
      response.cookie(sessionName, token, { ...cookieOptions, maxAge: maxLifetime });
    },
    clearSession(response) {
      response.clearCookie(sessionName, cookieOptions);
    },
    csrfToken(request, response) {
      const nonce = readCookie(request, csrfName) ?? newToken();
      const expires = String(Date.now() + csrfLifetime);
      response.cookie(csrfName, nonce, { ...cookieOptions, maxAge: csrfLifetime });
      return expires + '.' + sign(request, nonce, expires);
    },
    requireCsrf(request, _response, next) {
      if (!origins.has(request.get('Origin'))) {
        throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
      }
      const nonce = readCookie(request, csrfName);
      const input = request.get('X-CSRF-Token') ?? '';
      if (nonce && /^\d{13}\.[A-Za-z0-9_-]{43}$/.test(input)) {
        const [expires, signature] = input.split('.');
        if (Number(expires) > Date.now()
          && timingSafeEqual(Buffer.from(signature), Buffer.from(sign(request, nonce, expires)))) return next();
      }
      throw new ApiError(403, 'CSRF_INVALID', 'A valid CSRF token is required.');
    }
  };
}

const validSession = (now) => ({
  createdAt: { gt: new Date(now.getTime() - maxLifetime) },
  lastActivityAt: { gt: new Date(now.getTime() - idleLifetime) }
});

export async function getSession(db, idHash, now) {
  if (!idHash) return null;
  const session = await db.session.findUnique({
    where: { idHash, ...validSession(now) },
    select: { user: { select: safeUser } }
  });
  return isUsableAccount(session?.user) ? { idHash, user: session.user } : null;
}

export function requireAuthentication(db, security, clock) {
  return async (request, response, next) => {
    const auth = await getSession(db, security.sessionId(request), clock());
    if (!auth) throw authenticationRequired();
    response.locals.auth = auth;
    next();
  };
}

export async function rotateSession(tx, previousId, userId, now) {
  if (previousId) await tx.session.deleteMany({ where: { idHash: previousId } });
  const token = newToken();
  await tx.session.create({
    data: { idHash: digest(token), userId, createdAt: now, lastActivityAt: now, data: {} }
  });
  return token;
}

export async function refreshSession(db, idHash, now) {
  const active = validSession(now);
  const updated = await db.$executeRaw`
    UPDATE sessions SET last_activity_at = GREATEST(last_activity_at, ${now}::timestamptz)
      WHERE session_id_hash = ${idHash} AND created_at > ${active.createdAt.gt}
        AND last_activity_at > ${active.lastActivityAt.gt}
  `;
  if (updated !== 1) throw authenticationRequired();
}

export function revokeAccountSessions(tx, userId) {
  return tx.session.deleteMany({ where: { userId } });
}

export async function pruneExpired(db, now) {
  const active = validSession(now);
  await db.session.deleteMany({
    where: { OR: [{ createdAt: { lte: active.createdAt.gt } }, { lastActivityAt: { lte: active.lastActivityAt.gt } }] }
  });
  await db.passwordResetToken.deleteMany({ where: { expiresAt: { lte: now } } });
}

import { ApiError } from '../http/responses.js';
import { lockAccount, safeUser, withUniqueEmail } from './account-store.js';
import { writeAudit } from './audit.js';
import { isUsableAccount, internalRoles } from './authorization.js';
import { hashPassword, unusablePassword, verifyPassword } from './passwords.js';
import { revokeAccountSessions, rotateSession } from './sessions.js';
import { activationPurpose, digest, issueAccountToken, minute, newToken, resetPurpose } from './tokens.js';

const loginWindow = 15 * minute;
const failureLimit = 5;
const withPassword = { ...safeUser, passwordHash: true };
const invalidToken = () => new ApiError(400, 'INVALID_TOKEN', 'The link is invalid or expired.');

export function createAuthentication({ db, mailer, clock }) {
  let dummyHash;

  async function register({ password, ...contact }) {
    const passwordHash = await hashPassword(password);
    return withUniqueEmail(() => db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { ...contact, passwordHash, role: 'Adopter', accountStatus: 'Active' }, select: safeUser
      });
      await writeAudit(tx, 'REGISTERED', user.id, user.id);
      return user;
    }));
  }

  async function login({ email, password }, previousId) {
    const decoy = await (dummyHash ??= hashPassword(newToken()));
    const result = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw`SELECT user_id AS id FROM users WHERE email = ${email} FOR UPDATE`;
      const user = row && await tx.user.findUnique({
        where: { id: row.id },
        select: { ...withPassword, failedLoginAt: true, loginRestrictedUntil: true }
      });
      const now = clock();
      const canSignIn = isUsableAccount(user) && !(user.loginRestrictedUntil > now);
      const hasHash = user?.passwordHash.startsWith('$argon2id$');
      const verified = await verifyPassword(canSignIn && hasHash ? user.passwordHash : decoy, password);
      if (!canSignIn) return null;

      if (!verified || !hasHash) {
        const failedLoginAt = user.failedLoginAt.filter((date) => date.getTime() > now.getTime() - loginWindow);
        failedLoginAt.push(now);
        await tx.user.update({
          where: { id: user.id },
          data: { failedLoginAt, loginRestrictedUntil: failedLoginAt.length >= failureLimit ? new Date(now.getTime() + loginWindow) : null }
        });
        return null;
      }

      await tx.user.update({ where: { id: user.id }, data: { failedLoginAt: [], loginRestrictedUntil: null } });
      const token = await rotateSession(tx, previousId, user.id, now);
      await writeAudit(tx, 'SIGNED_IN', user.id, user.id);
      const { passwordHash: _hash, failedLoginAt: _attempts, loginRestrictedUntil: _lock, ...profile } = user;
      return { profile, token };
    });
    if (!result) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    return result;
  }

  async function requestReset(email) {
    const token = await db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw`SELECT user_id AS id FROM users WHERE email = ${email} FOR UPDATE`;
      if (!row) return null;
      const user = await tx.user.findUnique({ where: { id: row.id }, select: withPassword });
      if (!isUsableAccount(user) || user.passwordHash === unusablePassword) return null;
      const now = clock();
      const recent = await tx.passwordResetToken.findFirst({
        where: { userId: user.id, purpose: resetPurpose, createdAt: { gt: new Date(now.getTime() - minute) } },
        select: { tokenHash: true }
      });
      if (recent) return null;
      return issueAccountToken(tx, user.id, resetPurpose, now, 30 * minute);
    });
    if (token) await mailer.send(resetPurpose, email, token);
  }

  async function confirmToken({ token, password }, purpose) {
    const tokenHash = digest(token);
    const usableToken = (now) => ({ tokenHash, purpose, usedAt: null, expiresAt: { gt: now } });
    const candidate = await db.passwordResetToken.findUnique({
      where: usableToken(clock()), select: { userId: true }
    });
    if (!candidate) throw invalidToken();
    const passwordHash = await hashPassword(password);

    await db.$transaction(async (tx) => {
      const { userId } = candidate;
      await lockAccount(tx, userId);
      const user = await tx.user.findUnique({ where: { id: userId }, select: withPassword });
      const activating = purpose === activationPurpose;
      const allowed = activating
        ? user?.accountStatus === 'PendingActivation' && user.passwordHash === unusablePassword
          && internalRoles.includes(user.role) && user.staff?.employmentStatus === 'Active'
        : isUsableAccount(user) && user.passwordHash !== unusablePassword;
      if (!allowed) throw invalidToken();
      const now = clock();
      const consumed = await tx.passwordResetToken.updateMany({
        where: { ...usableToken(now), userId }, data: { usedAt: now }
      });
      if (consumed.count !== 1) throw invalidToken();

      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, failedLoginAt: [], loginRestrictedUntil: null, ...(activating && { accountStatus: 'Active' }) }
      });
      await revokeAccountSessions(tx, userId);
      await writeAudit(tx, activating ? 'EMPLOYEE_ACTIVATED' : 'PASSWORD_RESET', userId, userId);
    });
  }

  return { register, login, requestReset, confirmToken };
}

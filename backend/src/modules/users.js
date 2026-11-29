import { ApiError } from '../http/responses.js';
import { lockAccount, lockInternalAccounts, safeUser, withUniqueEmail } from './account-store.js';
import { writeAudit } from './audit.js';
import { authenticationRequired, internalRoles, isUsableAccount } from './authorization.js';
import { hashPassword, unusablePassword } from './passwords.js';
import { getSession, revokeAccountSessions } from './sessions.js';
import { activationPurpose, issueAccountToken } from './tokens.js';

const internal = { role: { in: internalRoles } };
const notFound = () => new ApiError(404, 'USER_NOT_FOUND', 'Internal account not found.');
const unavailable = () => new ApiError(409, 'ACTIVATION_UNAVAILABLE', 'Account is not ready for activation.');

export function initializeAdministrator(db, { password, ...contact }) {
  return withUniqueEmail(async () => {
    const passwordHash = await hashPassword(password);
    return db.$transaction(async (tx) => {
      await lockInternalAccounts(tx);
      if (await tx.user.count({ where: { role: 'Administrator' } })) {
        throw new ApiError(409, 'ADMINISTRATOR_EXISTS', 'An Administrator account already exists.');
      }
      const user = await tx.user.create({
        data: {
          ...contact, role: 'Administrator', accountStatus: 'Active', passwordHash,
          staff: { create: { position: 'System Administrator', employmentStatus: 'Active' } }
        },
        select: safeUser
      });
      await writeAudit(tx, 'ADMINISTRATOR_INITIALIZED', user.id, user.id);
      return user;
    });
  });
}

export function createUsers({ db, mailer, clock, activationLifetime }) {
  function adminMutation(auth, operation) {
    return db.$transaction(async (tx) => {
      await lockInternalAccounts(tx);
      await lockAccount(tx, auth.user.id);
      const current = await getSession(tx, auth.idHash, clock());
      if (current?.user.role !== 'Administrator') throw authenticationRequired();
      return operation(tx, current.user.id);
    });
  }

  function updateProfile(auth, data) {
    return db.$transaction(async (tx) => {
      await lockAccount(tx, auth.user.id);
      if (!await getSession(tx, auth.idHash, clock())) throw authenticationRequired();
      return tx.user.update({ where: { id: auth.user.id }, data, select: safeUser });
    });
  }

  async function list({ page, limit }) {
    const [items, total] = await db.$transaction([
      db.user.findMany({ where: internal, orderBy: { id: 'asc' }, skip: (page - 1) * limit, take: limit, select: safeUser }),
      db.user.count({ where: internal })
    ], { isolationLevel: 'RepeatableRead' });
    return { items, page, limit, total };
  }

  async function get(userId) {
    const user = await db.user.findUnique({ where: { id: userId, ...internal }, select: safeUser });
    if (!user) throw notFound();
    return user;
  }

  async function provision(auth, { position, isVeterinarian, ...account }) {
    const { user, token } = await withUniqueEmail(() => adminMutation(auth, async (tx, actorId) => {
      const user = await tx.user.create({
        data: {
          ...account, passwordHash: unusablePassword, accountStatus: 'PendingActivation',
          staff: { create: { position, isVeterinarian, employmentStatus: 'Active' } }
        },
        select: safeUser
      });
      const token = await issueAccountToken(tx, user.id, activationPurpose, clock(), activationLifetime);
      await writeAudit(tx, 'EMPLOYEE_PROVISIONED', actorId, user.id, { role: user.role });
      return { user, token };
    }));
    const delivered = await mailer.send(activationPurpose, user.email, token);
    return { user, delivery: delivered ? 'sent' : 'failed' };
  }

  async function update(auth, userId, { position, employmentStatus, isVeterinarian, ...account }) {
    return adminMutation(auth, async (tx, actorId) => {
      await lockAccount(tx, userId);
      const before = await tx.user.findUnique({
        where: { id: userId, ...internal }, select: { ...safeUser, passwordHash: true }
      });
      if (!before) throw notFound();
      const after = {
        ...before, ...account, staff: {
          ...before.staff, employmentStatus: employmentStatus ?? before.staff.employmentStatus,
          isVeterinarian: isVeterinarian ?? before.staff.isVeterinarian
        }
      };
      if ((after.accountStatus === 'Active' && before.passwordHash === unusablePassword)
        || (after.accountStatus === 'PendingActivation' && before.passwordHash !== unusablePassword)) {
        throw unavailable();
      }
      if (before.role === 'Administrator' && isUsableAccount(before)
        && (after.role !== 'Administrator' || !isUsableAccount(after))) {
        const alternatives = await tx.user.count({
          where: {
            id: { not: userId }, role: 'Administrator', accountStatus: 'Active',
            passwordHash: { startsWith: '$argon2id$' }, staff: { employmentStatus: 'Active' },
            OR: [{ loginRestrictedUntil: null }, { loginRestrictedUntil: { lte: clock() } }]
          }
        });
        if (!alternatives) throw new ApiError(409, 'LAST_ADMINISTRATOR', 'At least one usable Administrator is required.');
      }

      const changed = await tx.user.update({
        where: { id: userId },
        data: { ...account, staff: { update: { position, employmentStatus, isVeterinarian } } },
        select: safeUser
      });
      const changes = [
        ['ROLE_CHANGED', before.role, changed.role, 'previousRole', 'role'],
        ['ACCOUNT_STATUS_CHANGED', before.accountStatus, changed.accountStatus, 'previousStatus', 'status'],
        ['EMPLOYMENT_STATUS_CHANGED', before.staff.employmentStatus, changed.staff.employmentStatus, 'previousStatus', 'status'],
        ['VETERINARIAN_ELIGIBILITY_CHANGED', before.staff.isVeterinarian, changed.staff.isVeterinarian, 'previousEligibility', 'eligible']
      ];
      let revoke = false;
      for (const [action, from, to, fromField, toField] of changes) {
        if (from === to) continue;
        revoke = true;
        await writeAudit(tx, action, actorId, userId, { [fromField]: from, [toField]: to });
      }
      if (revoke) {
        await revokeAccountSessions(tx, userId);
        if (changed.accountStatus === 'Inactive' || changed.staff.employmentStatus === 'Inactive') {
          await tx.passwordResetToken.deleteMany({ where: { userId, usedAt: null } });
        }
      }
      return changed;
    });
  }

  async function resend(auth, userId) {
    const { email, token } = await adminMutation(auth, async (tx) => {
      await lockAccount(tx, userId);
      const user = await tx.user.findUnique({ where: { id: userId, ...internal }, select: safeUser });
      if (!user) throw notFound();
      if (user.accountStatus !== 'PendingActivation' || user.staff?.employmentStatus !== 'Active') throw unavailable();
      return { email: user.email, token: await issueAccountToken(tx, user.id, activationPurpose, clock(), activationLifetime) };
    });
    return { delivery: await mailer.send(activationPurpose, email, token) ? 'sent' : 'failed' };
  }

  return { updateProfile, list, get, provision, update, resend };
}

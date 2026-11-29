import { createHash, randomBytes } from 'node:crypto';

export const minute = 60_000;
export const hour = 60 * minute;
export const resetPurpose = 'PasswordReset';
export const activationPurpose = 'EmployeeActivation';
export const newToken = () => randomBytes(32).toString('base64url');
export const digest = (token) => createHash('sha256').update(token).digest('hex');

export async function issueAccountToken(tx, userId, purpose, createdAt, lifetime) {
  const token = newToken();
  await tx.passwordResetToken.deleteMany({ where: { userId, purpose, usedAt: null } });
  await tx.passwordResetToken.create({
    data: { userId, purpose, tokenHash: digest(token), createdAt, expiresAt: new Date(createdAt.getTime() + lifetime) }
  });
  return token;
}

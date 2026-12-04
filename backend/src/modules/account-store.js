import { ApiError } from '../http/responses.js';

export const safeUser = {
  id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true,
  role: true, accountStatus: true, address: true, city: true, state: true, zipCode: true,
  staff: { select: { id: true, position: true, employmentStatus: true, isVeterinarian: true } }
};

export async function lockAccount(tx, userId) {
  await tx.$queryRaw`SELECT user_id FROM users WHERE user_id = ${userId} FOR UPDATE`;
}

export async function lockInternalAccounts(tx, { shared = false } = {}) {
  // Clinical writes can run together while coordinating with exclusive account changes.
  if (shared) await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(428448, 1)`;
  else await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(428448, 1)`;
}

export async function withUniqueEmail(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.code === 'P2002') throw new ApiError(409, 'EMAIL_UNAVAILABLE', 'Email address is already in use.');
    throw error;
  }
}

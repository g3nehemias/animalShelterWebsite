import argon2 from 'argon2';

const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const unusablePassword = '!';
export const hashPassword = (password) => argon2.hash(password, options);

export async function verifyPassword(hash, password) {
  if (!hash?.startsWith('$argon2id$')) return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export const phonePattern = String.raw`\+?(?=(?:[^0-9]*[0-9]){7})[0-9\(\). \-]{7,20}`;

export function validateNewPassword(password, confirmation) {
  const length = [...password].length;
  if (length < 12 || length > 128) throw new Error('Use 12 to 128 characters for your password.');
  if (password !== confirmation) throw new Error('Passwords do not match.');
}

export function profileFields(user) {
  const { firstName, lastName, phone, address, city, state, zipCode } = user;
  return { firstName, lastName, phone, address, city, state, zipCode };
}

export function profileChanges(draft, user) {
  const changes = profileFields(draft);
  for (const key of Object.keys(changes)) {
    const value = typeof changes[key] === 'string' ? changes[key].trim() : changes[key];
    changes[key] = ['address', 'city', 'state', 'zipCode'].includes(key) ? value || null : value;
    if (changes[key] === user[key]) delete changes[key];
  }
  return changes;
}

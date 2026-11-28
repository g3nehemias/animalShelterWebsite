export function resolveRuntimeConfig(env) {
  const host = env.HOST ?? '127.0.0.1';
  if (!host.trim()) throw new Error('HOST must not be blank.');
  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 through 65535.');
  }

  const allowedOrigins = env.CORS_ALLOWED_ORIGINS?.trim()
    ? env.CORS_ALLOWED_ORIGINS.split(',').map((value) => value.trim())
    : [];
  for (const origin of allowedOrigins) {
    const url = URL.parse(origin);
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error('CORS_ALLOWED_ORIGINS must contain exact HTTP(S) origins separated by commas.');
    }
  }

  return { host, port, allowedOrigins };
}

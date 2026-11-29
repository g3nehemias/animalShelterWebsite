import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { loadDatabaseConfig } from '../src/database-config.js';
import { createDatabase } from '../src/database.js';
import { registration } from '../src/modules/account-input.js';
import { initializeAdministrator } from '../src/modules/users.js';

async function readInput() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (hidden) callback();
      else stdout.write(chunk, callback);
    }
  });
  output.columns = stdout.columns;
  const prompt = createInterface({ input: stdin, output, terminal: true, historySize: 0 });
  const cancellation = new AbortController();
  prompt.once('close', () => cancellation.abort());
  prompt.once('SIGINT', () => cancellation.abort());
  const options = { signal: cancellation.signal };
  try {
    const firstName = await prompt.question('First name: ', options);
    const lastName = await prompt.question('Last name: ', options);
    const email = await prompt.question('Email: ', options);
    const phone = await prompt.question('Phone: ', options);
    hidden = true;
    stdout.write('Password (input hidden): ');
    const password = await prompt.question('', options);
    stdout.write('\nConfirm password (input hidden): ');
    const confirmation = await prompt.question('', options);
    if (password !== confirmation) throw new Error('PASSWORD_MISMATCH');
    return registration.safeParse({ firstName, lastName, email, phone, password });
  } finally {
    if (hidden) stdout.write('\n');
    prompt.close();
  }
}

let database;
try {
  if (process.argv.length !== 2 || !stdin.isTTY || !stdout.isTTY) {
    throw new Error('INTERACTIVE_REQUIRED');
  }
  const config = loadDatabaseConfig();
  if (!config) throw new Error('DATABASE_REQUIRED');
  const input = await readInput();
  if (!input.success) throw new Error('INVALID_INPUT');
  database = createDatabase(config);
  await initializeAdministrator(database.client, input.data);
  console.info('Administrator initialized.');
} catch (error) {
  const guidance = {
    INTERACTIVE_REQUIRED: 'Run this command in an interactive terminal without arguments.',
    DATABASE_REQUIRED: 'Configure and verify the database first.',
    PASSWORD_MISMATCH: 'Passwords do not match.',
    INVALID_INPUT: 'Enter a valid name, email, phone, and 12–128 character password.',
    ADMINISTRATOR_EXISTS: 'An Administrator account already exists.',
    EMAIL_UNAVAILABLE: 'The email address is already in use.',
    ABORT_ERR: 'Administrator initialization cancelled.'
  };
  console.error(guidance[error.code ?? error.message] ?? 'Administrator initialization failed.');
  process.exitCode = 1;
} finally {
  await database?.close().catch(() => {
    console.error('Could not close the database connection.');
    process.exitCode = 1;
  });
}

import { loadDatabaseConfig } from '../src/database-config.js';

try {
  const config = loadDatabaseConfig();
  if (!config) throw new Error('Create backend/.env from backend/.env.example first.');
  console.log(JSON.stringify(config.target, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

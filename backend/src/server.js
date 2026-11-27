import 'dotenv/config';
import { createApp } from './app.js';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? '3000');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 through 65535.');
}

createApp().listen(port, host, (error) => {
  if (error) {
    throw error;
  }
  console.log(`ASMS API listening on ${host}:${port}`);
});

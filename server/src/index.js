import { start } from './app.js';

const server = await start();
console.log(`Krikbuzz Live listening on :${server.port}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.stop().finally(() => process.exit(0)));
}

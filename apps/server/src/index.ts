import { loadConfig } from './config/env.js';
import { createCipherChatServer } from './app.js';

async function main() {
  const config = loadConfig();
  const instance = await createCipherChatServer(config);

  instance.server.listen(config.PORT, () => {
    console.log(
      `CipherChat Server running on http://localhost:${config.PORT} (db=${instance.dbMode}, cache=${instance.cache.mode}, storage=${instance.storage.mode})`
    );
  });

  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start CipherChat server:', err);
  process.exit(1);
});

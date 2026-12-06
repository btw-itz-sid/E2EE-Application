import { config } from './config.js';
import { createApp } from './app.js';

const { server } = createApp(config);

server.listen(config.port, () => {
  console.log(`E2EE Chat Server listening on http://localhost:${config.port}`);
});

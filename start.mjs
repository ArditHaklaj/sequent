import { createServer } from 'node:http';
import { handle } from './server.mjs';

createServer(handle).listen(
  Number(process.env.PORT || 3030),
  process.env.HOST || '127.0.0.1',
  function () {
    const { address, port } = this.address();
    console.log(`Sequent · ${process.env.REGISTRY_MODE || 'local'} · http://${address}:${port}`);
  },
);

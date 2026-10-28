// Separate API process for route-level concurrency tests. All scheduling and
// failure injection is here, never in production handlers.
import express from 'express';
import { pool } from '@workspace/db';
import router from '../../src/routes/pipeyard.ts';

let heldName;
let failName;
let releaseWrite;
pool.on('connect', client => {
  const query = client.query.bind(client);
  client.query = (...args) => {
    const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
    const values = Array.isArray(args[1]) ? args[1] : args[0]?.values;
    const inserting = /insert into "yard_personal_preferences"/i.test(text ?? '');
    if (inserting && values?.includes(failName)) {
      failName = undefined;
      // Real database error leaves the transaction aborted until rollback.
      return query('select 1 / 0');
    }
    if (inserting && values?.includes(heldName)) {
      heldName = undefined;
      return new Promise(resolve => {
        const timeout = setTimeout(() => {
          releaseWrite = undefined;
          resolve();
        }, 15000);
        releaseWrite = () => {
          clearTimeout(timeout);
          releaseWrite = undefined;
          resolve();
        };
        process.send({ type: 'write-held' });
      }).then(() => query(...args));
    }
    return query(...args);
  };
});

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  // Fixture-only identity; production still uses Clerk.
  req.auth = Object.assign(() => ({
    userId: req.get('x-test-user'), tokenType: 'session_token',
  }), { [Symbol.for('@clerk/express.auth')]: true });
  next();
});
app.use('/api', router);
app.use((_error, _req, res, _next) => res.status(500).json({ error: 'Fixture write failed' }));
const server = app.listen(0, '127.0.0.1', () => {
  process.send({ type: 'ready', port: server.address().port });
});
process.on('message', message => {
  if (message.type === 'hold') {
    heldName = message.name;
    process.send({ type: 'armed' });
  } else if (message.type === 'fail') {
    failName = message.name;
    process.send({ type: 'armed' });
  } else if (message.type === 'release') {
    releaseWrite?.();
  } else if (message.type === 'stop') {
    releaseWrite?.();
    server.closeAllConnections();
    server.close(async () => {
      await pool.end();
      process.disconnect();
    });
  }
});

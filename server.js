import { createServer } from 'node:http';
import { openDatabase } from './src/database.js';
import { openPostgres } from './src/postgres.js';
import { createHandler } from './src/http.js';

const db = process.env.DATABASE_URL ? openPostgres(process.env.DATABASE_URL) : openDatabase();
const server = createServer(createHandler(db));

server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log(`Overlap listening on port ${server.address().port}`);
});

function shutdown() {
  server.close(async () => { await db.close(); });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

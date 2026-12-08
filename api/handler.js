import { createHandler } from '../src/http.js';
import { openPostgres } from '../src/postgres.js';

// Vercel rewrites /api/... here and keeps the requested path in the route parameter.
export const config = { api: { bodyParser: false } };
let handler;
export default async function api(req, res) {
  if (!process.env.DATABASE_URL) return res.status(503).json({ error: 'Database is not configured.' });
  const route = new URL(req.url, 'http://localhost').searchParams.get('route');
  if (route) req.url = '/api/' + route.replace(/^\/+/, '');
  handler ||= createHandler(openPostgres(process.env.DATABASE_URL));
  return handler(req, res);
}

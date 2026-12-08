import pg from 'pg';

// Event timestamps are milliseconds and are validated to stay within JavaScript's safe range.
pg.types.setTypeParser(20, (value) => Number(value));

function postgresQuery(sql) {
  let parameter = 0;
  const ignore = /^INSERT OR IGNORE\b/i.test(sql);
  let query = sql.replace(/^INSERT OR IGNORE\b/i, 'INSERT')
    .replace(/\b(events|guests|reactions)\b/g, 'overlap_app.$1')
    .replace(/\b(start|end)(?=\s*[=,)])/g, '"$1"')
    .replace(/\browid\b/g, 'created_order')
    .replace(/\?/g, () => '$' + ++parameter);
  if (ignore) query += ' ON CONFLICT DO NOTHING';
  return query;
}

export function openPostgres(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required for the hosted database.');
  if (process.env.VERCEL && !['require', 'verify-ca', 'verify-full'].includes(new URL(connectionString).searchParams.get('sslmode'))) {
    throw new Error('DATABASE_URL must require an encrypted PostgreSQL connection on Vercel.');
  }
  // pg's connection-string SSL options override an explicit ssl object, so remove
  // sslmode when supplying the trusted Supabase CA ourselves.
  const ca = process.env.SUPABASE_DB_CA;
  let ssl;
  if (ca) {
    const url = new URL(connectionString);
    url.searchParams.delete('sslmode');
    connectionString = url.toString();
    ssl = { ca: ca.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  }
  const pool = new pg.Pool({ connectionString, ssl, max: 1, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000, allowExitOnIdle: true });
  pool.on('error', (error) => console.error('Database connection error:', error.message));
  return {
    prepare(sql) {
      const text = postgresQuery(sql);
      return {
        async get(...args) { const result = await pool.query(text, args); return result.rows[0]; },
        async all(...args) { const result = await pool.query(text, args); return result.rows; },
        async run(...args) { const result = await pool.query(text, args); return { changes: result.rowCount }; },
      };
    },
    async batch(statements) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const [sql, args] of statements) await client.query(postgresQuery(sql), args);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
    close() { return pool.end(); },
  };
}

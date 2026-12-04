import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
export function loadConfig(service, mode, directory) {
  if (!['local', 'remote-db', 'deploy'].includes(mode)) throw new Error('Invalid run mode');
  // Named file is authoritative, preventing stale shell DATABASE_URL from selecting another DB.
  let env = process.env;
  if (mode !== 'deploy') {
    try { env = parseEnv(readFileSync(new URL(`config/.env.${mode}`, directory), 'utf8')); }
    catch { throw new Error(`Missing config/.env.${mode}. Run npm run setup:local or copy the remote-db example and configure it.`); }
  }
  if (!env.DATABASE_URL || env.DATABASE_URL.includes('REPLACE')) throw new Error('DATABASE_URL is missing or contains placeholder values');
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error('Invalid DATABASE_URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must use PostgreSQL');
  const integer = (name, fallback, min, max) => {
    const v = Number(env[name] ?? fallback);
    if (!Number.isInteger(v) || v < min || v > max) throw new Error(`Invalid ${name}`);
    return v;
  };
  const tls = env.DB_SSL ?? (mode === 'local' ? 'disable' : 'verify');
  if (!['disable','verify'].includes(tls) || (mode !== 'local' && tls !== 'verify')) throw new Error('Remote/deploy database requires DB_SSL=verify');
  // Avoid URL sslmode overriding explicit TLS options in pg.
  for (const key of ['sslmode','sslcert','sslkey','sslrootcert','ssl','uselibpqcompat']) {
    if (url.searchParams.has(key)) throw new Error('Configure TLS using DB_SSL / DB_SSL_CA_FILE, not SSL query parameters in DATABASE_URL');
  }
  let ssl = false;
  if (tls === 'verify') {
    ssl = { rejectUnauthorized: true };
    if (env.DB_SSL_CA_FILE) ssl.ca = readFileSync(env.DB_SSL_CA_FILE, 'utf8');
  }
  const queryTimeoutMs = integer('DB_QUERY_TIMEOUT_MS', 3000, 100, 30000);
  return { service, mode, host: env.HOST || (mode === 'deploy' ? '0.0.0.0' : '127.0.0.1'),
    port: integer('PORT', service === 'academic' ? 3001 : 3002, 1, 65535),
    database: url.pathname.slice(1), pool: { connectionString: env.DATABASE_URL, ssl,
      max: integer('DB_POOL_MAX', 5, 1, 50), connectionTimeoutMillis: integer('DB_CONNECT_TIMEOUT_MS', 3000, 100, 30000),
      statement_timeout: queryTimeoutMs,
      // Bound the client wait even when PostgreSQL's response cannot reach the API.
      // pool.query releases the connection with the error, discarding it from the pool.
      query_timeout: queryTimeoutMs,
      idleTimeoutMillis: 10000, options: '-c timezone=Asia/Ho_Chi_Minh' } };
}

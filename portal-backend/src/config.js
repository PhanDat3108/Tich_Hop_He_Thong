import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { DEFAULT_FAILURE_THRESHOLD, DEFAULT_COOLDOWN_MS } from './circuit-breaker.js';

function parseHttpUrl(raw, name) {
  if (!raw || raw.includes('REPLACE')) {
    throw new Error(`${name} is missing or contains placeholder values`);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid ${name}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`${name} must use http or https`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

function parseInteger(env, name, fallback, min, max) {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

function parseCorsOrigins(raw) {
  if (raw === undefined) {
    return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  }
  return String(raw)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function loadConfig(mode, directory = new URL('../', import.meta.url)) {
  if (!['local', 'remote', 'deploy'].includes(mode)) {
    throw new Error('Invalid run mode (expected local, remote, or deploy)');
  }

  let env = process.env;
  if (mode !== 'deploy') {
    try {
      env = parseEnv(readFileSync(new URL(`config/.env.${mode}`, directory), 'utf8'));
    } catch {
      throw new Error(
        `Missing config/.env.${mode}. Run npm run setup:local or copy config/.env.${mode}.example and configure it.`
      );
    }
  }

  const academicApiUrl = parseHttpUrl(env.ACADEMIC_API_URL, 'ACADEMIC_API_URL');
  const financeApiUrl = parseHttpUrl(env.FINANCE_API_URL, 'FINANCE_API_URL');
  const defaultTimeout = env.UPSTREAM_TIMEOUT_MS !== undefined
    ? parseInteger(env, 'UPSTREAM_TIMEOUT_MS', 4000, 100, 30000)
    : 4000;

  return {
    service: 'portal',
    mode,
    host: env.HOST || (mode === 'deploy' ? '0.0.0.0' : '127.0.0.1'),
    port: parseInteger(env, 'PORT', 3000, 1, 65535),
    academicApiUrl,
    financeApiUrl,
    academicTimeoutMs: parseInteger(env, 'ACADEMIC_TIMEOUT_MS', defaultTimeout, 100, 30000),
    financeTimeoutMs: parseInteger(env, 'FINANCE_TIMEOUT_MS', defaultTimeout, 100, 30000),
    circuitFailureThreshold: parseInteger(env, 'CIRCUIT_FAILURE_THRESHOLD', DEFAULT_FAILURE_THRESHOLD, 1, 100),
    circuitCooldownMs: parseInteger(env, 'CIRCUIT_COOLDOWN_MS', DEFAULT_COOLDOWN_MS, 100, 300000),
    corsAllowedOrigins: parseCorsOrigins(env.CORS_ALLOWED_ORIGINS),
  };
}

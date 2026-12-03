import { loadConfig } from './config.js';
import { createPortalApp } from './app.js';

let config;
try {
  config = loadConfig(process.argv[2] || 'deploy', new URL('../', import.meta.url));
} catch (err) {
  console.error('Configuration error:', err.message);
  process.exit(1);
}

const app = createPortalApp(config);

const server = app.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      service: config.service,
      mode: config.mode,
      host: config.host,
      port: config.port,
      academic_api_url: config.academicApiUrl,
      finance_api_url: config.financeApiUrl,
      academic_timeout_ms: config.academicTimeoutMs,
      finance_timeout_ms: config.financeTimeoutMs,
    })
  );
});

server.on('error', (err) => {
  console.error('Server error:', err.code || err.message);
  process.exitCode = 1;
});

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => process.exit(1), 10000);
  timer.unref();
  server.close(() => clearTimeout(timer));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

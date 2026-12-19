// pm2 process file. Run on the SERVER after `npm ci --include=dev && npm run build`:
//   pm2 start ecosystem.config.js && pm2 save
// It starts the compiled files in dist/ (never the .ts sources). Secrets stay in .env, not here.
module.exports = {
  apps: [
    {
      name: 'spendwise',
      script: 'dist/server.js',
      cwd: __dirname, // so .env is found
      instances: 1, // login rate limits are per process; keep one until they use a shared store
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '500M',
      kill_timeout: 12000, // the API waits up to 10 s for requests in progress on restart
      env: {
        NODE_ENV: 'production',
      },
    },
    {
      // Hourly background jobs (app discovery). Must run as ONE process.
      name: 'spendwise-worker',
      script: 'dist/src/worker/index.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '400M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};

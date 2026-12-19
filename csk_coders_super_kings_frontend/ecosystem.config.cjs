// PM2 config for serving the built frontend (dist/) as a single-page app.
// Build first:  npm ci && npm run build
// Then start:   pm2 start ecosystem.config.cjs
// Requires:     npm install -g pm2 serve
module.exports = {
  apps: [
    {
      name: 'spendwise-web',
      script: 'serve',
      // -s = SPA fallback to index.html, -l = listen port
      args: '-s dist -l 3000',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};

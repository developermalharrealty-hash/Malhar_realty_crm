// PM2 process file — `pm2 start ecosystem.config.cjs`
// Reads secrets from .env.production in the app folder (loaded by Next.js).
module.exports = {
  apps: [
    {
      name: 'malhar-crm',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '700M',
      kill_timeout: 10000,
      env: {
        NODE_ENV: 'production',
      },
      out_file: './logs/out.log',
      error_file: './logs/error.log',
      time: true,
    },
  ],
}

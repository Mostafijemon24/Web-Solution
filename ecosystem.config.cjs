module.exports = {
  apps: [
    {
      name: "web-solution",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3000",
      instances: 1,
      autorestart: true,
      max_memory_restart: "512M",
      env: { NODE_ENV: "production" },
    },
    {
      name: "web-solution-worker",
      cwd: __dirname,
      script: "node_modules/tsx/dist/cli.mjs",
      args: "src/worker/index.ts",
      instances: 1,
      autorestart: true,
      env: { NODE_ENV: "production" },
    },
  ],
};

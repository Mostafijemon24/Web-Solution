const fs = require("fs");
const path = require("path");

function loadEnv() {
  const env = { NODE_ENV: "production" };
  try {
    const raw = fs.readFileSync(path.join(__dirname, ".env"), "utf8");
    for (const line of raw.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      env[k] = v;
    }
  } catch {
    /* .env is created on the server */
  }
  return env;
}

const env = loadEnv();
const port = env.PORT || "3030";

module.exports = {
  apps: [
    {
      name: "web-solution",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: `start -H 127.0.0.1 -p ${port}`,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "512M",
      env,
    },
    {
      name: "web-solution-worker",
      cwd: __dirname,
      script: "node_modules/tsx/dist/cli.mjs",
      args: "src/worker/index.ts",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "256M",
      env,
    },
  ],
};

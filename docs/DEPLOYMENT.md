# Hostinger VPS deployment

Stack: Node.js 20, PostgreSQL, Nginx, PM2, Let's Encrypt.

## 1. Server packages

```bash
apt update
apt install -y nginx postgresql postgresql-contrib certbot python3-certbot-nginx git
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
npm i -g pm2
```

## 2. Database

```bash
sudo -u postgres createuser websolution
sudo -u postgres createdb -O websolution websolution
sudo -u postgres psql -c "ALTER USER websolution PASSWORD 'use-a-long-secret';"
```

## 3. App

```bash
git clone <your-repo> /var/www/web-solution
cd /var/www/web-solution
cp .env.example .env
# edit .env — production APP_URL, secrets, DATABASE_URL, SMTP
npm ci
npx prisma migrate deploy
npm run build
```

## 4. Process manager

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

This starts:

- `web-solution` — Next.js (`next start`)
- `web-solution-worker` — monitoring engine

## 5. Nginx

```nginx
server {
  listen 80;
  server_name your-domain.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

```bash
certbot --nginx -d your-domain.com
```

## 6. Health

`GET /api/health` returns application + database status without secrets.

## 7. Backups

Use Hostinger snapshots plus `pg_dump` on a cron:

```bash
0 2 * * * pg_dump -U websolution websolution | gzip > /var/backups/ws-$(date +\%F).sql.gz
```

## 8. Environments

Keep separate `.env` files. Production must not reuse development `SESSION_SECRET`, `ENCRYPTION_KEY`, or database credentials.

# Hosting Verndly API on Linode (Docker)

This repo is configured to run `@vendly/api` in production on a Linode VPS using Docker Compose with:

- **`api`** — Multi-stage Node 22 Alpine container ([Dockerfile](../Dockerfile)) built from the pnpm monorepo root (includes `packages/gh-phone` and `apps/api/prisma/migrations/*.sql`, which auto-apply on boot via `PrismaService.applyPendingSql()`).
- **`redis`** — Redis 7 Alpine (`redis://redis:6379`) with AOF persistence for rate limits, OTP cooldowns, idempotency cache, and product cache.
- **`caddy`** — Caddy 2 ([deploy/Caddyfile](../deploy/Caddyfile)) for automatic Let's Encrypt HTTPS on `api.verndly.com`, 100 MB upload body limit, SSE streaming support (`flush_interval -1`), and proper `X-Forwarded-For` headers.

---

## 1. Point DNS to your Linode IP

Create an **A record** at your DNS provider:

- **Host:** `api` (`api.verndly.com`)
- **Value:** Your Linode public IPv4 address

---

## 2. One-Time Linode VPS Setup (Ubuntu 22.04 / 24.04)

```bash
# 1. Install Docker + Docker Compose plugin
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
newgrp docker

# 2. Open SSH, HTTP (Let's Encrypt challenge), and HTTPS
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# 3. Clone repository
sudo mkdir -p /opt/verndly && sudo chown -R "$USER:$USER" /opt/verndly
git clone https://github.com/alikamatu/vendly.git /opt/verndly
cd /opt/verndly

# 4. Create production API env file
cp apps/api/.env.example apps/api/.env
nano apps/api/.env
```

Set these key values inside `apps/api/.env`:

- `DATABASE_URL` & `DIRECT_URL` (your production Supabase Postgres URLs)
- `REDIS_URL="redis://redis:6379"`
- `FRONTEND_URL="https://verndly.com"`
- `ADMIN_URL="https://admin.verndly.com"`
- `BACKEND_URL="https://api.verndly.com"`
- `JWT_SECRET`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `CLOUDINARY_*`, `RESEND_API_KEY`, `ARKESEL_API_KEY`, `GEMINI_API_KEY`, `SENTRY_DSN`, `CRON_SECRET`
- `GUEST_CHECKOUT_ENABLED="true"` (when ready to enable guest checkout in production)

Optional: if your API domain is not `api.verndly.com`, create a root `.env` with `API_DOMAIN=your-domain.com`.

---

## 3. First Deploy

```bash
cd /opt/verndly
chmod +x deploy/linode-deploy.sh
./deploy/linode-deploy.sh
```

Verify:

```bash
docker compose ps
docker compose logs -f api
curl -i https://api.verndly.com/
```

---

## 4. Automatic Deploys from GitHub Actions (Optional)

[deploy-api.yml](../.github/workflows/deploy-api.yml) automatically deploys on every push to `main` touching API/Docker files once you add these GitHub repository secrets (**Settings → Secrets and variables → Actions**):

| Secret           | Example                                                     |
| ---------------- | ----------------------------------------------------------- |
| `LINODE_HOST`    | `172.104.xxx.xxx`                                           |
| `LINODE_USER`    | `deploy` (or `root`)                                        |
| `LINODE_SSH_KEY` | Private SSH key matching `~/.ssh/authorized_keys` on Linode |
| `LINODE_APP_DIR` | `/opt/verndly` _(optional, defaults to `/opt/verndly`)_     |
| `LINODE_PORT`    | `22` _(optional, defaults to `22`)_                         |

---

## 5. Useful Operations Commands

```bash
# View live logs
docker compose logs -f api caddy

# Restart API only
docker compose restart api

# Rebuild and redeploy manually
./deploy/linode-deploy.sh
```

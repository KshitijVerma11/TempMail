# TempMail Pro — Private Ingestion & Business Mail (`vinxa.in`)

A self-hosted private disposable email & business mailbox platform with an embedded **SMTP receiver**, **smart OTP extraction**, **isolated sandboxed HTML rendering**, **10-second auto-refresh countdown**, and **master password authentication**.

---

## Key Features

- **Private Master Auth**: Master password authentication, `bcrypt` hashing, rate-limited login, and scoped JWT tokens.
- **Built-in SMTP Engine**: Accepts inbound mail for `*@mail.vinxa.in` and `*@vinxa.in` (supports envelope/Bcc recipients and optional STARTTLS).
- **Smart OTP Extractor**: Detects 4–8 digit verification codes, alphanumeric pins, and activation links with 1-click copy badges.
- **10-Second Auto-Reload & Live Push**: Visual countdown timer plus authenticated WebSocket stream (`/ws`).
- **Isolated HTML Rendering**: Sanitized email HTML rendered inside a strict `sandbox="allow-popups allow-popups-to-escape-sandbox"` iframe (`srcdoc`) with zero access to parent origin storage.
- **Automatic Retention Cleanup**: Purges emails older than `EMAIL_RETENTION_DAYS` on startup and every 6 hours.

---

## DNS Setup for `vinxa.in`

Add these DNS records at your registrar / DNS provider (Cloudflare, Namecheap, Route53, etc.):

### 1. `A` Records (Point domain & mail host to your VPS IP)
| Type | Name / Host | Value / Target | TTL | Proxy Status (Cloudflare) |
| :--- | :--- | :--- | :--- | :--- |
| **A** | `mail` | `<YOUR_SERVER_PUBLIC_IP>` | Auto / 300 | **DNS Only** (Grey Cloud) |
| **A** | `@` | `<YOUR_SERVER_PUBLIC_IP>` | Auto / 300 | Proxied or DNS Only (if hosting Web UI on `vinxa.in`) |

> **Important for Cloudflare Users**: The `mail` A record **must** be **DNS Only** (Grey Cloud / unproxied) so direct TCP SMTP traffic on port `25` reaches your server.

### 2. `MX` Records (Route incoming mail to `mail.vinxa.in`)
| Type | Name / Host | Mail Server / Value | Priority | TTL |
| :--- | :--- | :--- | :--- | :--- |
| **MX** | `@` (for `*@vinxa.in`) | `mail.vinxa.in` | `10` | Auto / 300 |
| **MX** | `mail` (for `*@mail.vinxa.in`) | `mail.vinxa.in` | `10` | Auto / 300 |

### 3. `TXT` (SPF) Record (Recommended)
| Type | Name / Host | Value |
| :--- | :--- | :--- |
| **TXT** | `@` | `v=spf1 mx ~all` |

---

## Production Deployment (Docker Compose + HTTPS)

### 1. Configure `.env`
Copy `.env.example` to `.env` (or edit the existing `.env`) and set strong secrets:
```bash
cp .env.example .env
# Generate a 64-char JWT secret:
openssl rand -hex 32
```
Required in production (`NODE_ENV=production` refuses default secrets):
- `ADMIN_PASSWORD`: strong password (min 8 chars, not `admin123`)
- `JWT_SECRET`: random string (min 32 chars)
- `ALLOWED_DOMAINS=mail.vinxa.in,vinxa.in`
- `CORS_ORIGINS=https://mail.vinxa.in,https://vinxa.in`

### 2. Prepare Persistent Data Directory & Start Container
Because the container runs as the unprivileged `node` user (`uid 1000`), ensure `./data` is writable:
```bash
mkdir -p data
sudo chown -R 1000:1000 data
docker compose up -d --build
```
Check health status:
```bash
docker compose ps
curl -fsS http://127.0.0.1:3000/health
```

### 3. Firewall Rules
Open SMTP (`25/tcp`) and HTTPS/HTTP (`80/tcp`, `443/tcp`) — port `3000` is bound to `127.0.0.1` only:
```bash
sudo ufw allow 25/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```
> **Cloud VPS note**: Many providers (AWS, GCP, Azure, DigitalOcean, Vultr, Hetzner) block inbound/outbound port `25` by default. Verify port `25` is open in both your OS firewall and your cloud provider's security group / ticket policy.

### 4. Reverse Proxy (HTTPS + WebSockets)
Ready-to-use configs are provided in `deploy/`:
- **Caddy** (recommended, automatic Let's Encrypt TLS): copy [deploy/Caddyfile](deploy/Caddyfile) to `/etc/caddy/Caddyfile` and reload Caddy.
- **Nginx**: use [deploy/nginx.conf](deploy/nginx.conf) after obtaining certificates via Certbot (`certbot --nginx -d mail.vinxa.in -d vinxa.in`).

---

## Local Development & Smoke Test

```bash
npm install
# For local dev with NODE_ENV=development
npm start
# In another terminal, send a sample OTP email to SMTP_PORT (default 2525):
npm run test:send
```

# Deploying FinSight on AWS with $100 Credits

FinSight runs 6 core services (`web`, `api`, `worker`, `beat`, `postgres` with `pgvector`, and `redis`) behind **Caddy**.
To stretch **$100 in AWS credits** for **6–12 months**, avoid managed RDS + ElastiCache + ALB + NAT Gateway (~$80–150/month) and run the full stack on a **single EC2 instance**.

---

## Current Live Deployment Overview

- **Live Public URL**: `https://finsight-demo.duckdns.org` (DuckDNS + Caddy automatic Let's Encrypt HTTPS)
- **AWS Instance**: `finsight-production` — `t3.small` (2 vCPU, 2 GiB RAM), Ubuntu 24.04 LTS, `ap-southeast-2` (Sydney), 25 GiB EBS, 2 GiB persistent swap, `vm.overcommit_memory=1`
- **IP Addressing**: Dynamic public IPv4 (no Elastic IP assigned; update DuckDNS if the instance is stopped/started)
- **Compose Configuration**: Base [docker-compose.prod.yml](../compose/docker-compose.prod.yml) + EC2 override [docker-compose.ec2.yml](../compose/docker-compose.ec2.yml):
  - `worker`: capped at `--concurrency=1` for 2 GiB RAM headroom
  - `web`: `env_file: !reset []` so backend `.env` secrets are not injected into the Next.js runtime container
  - `caddy`: exposes ports `80:80` and `443:443` publicly for automatic HTTPS
- **Active Services**: `postgres` (`pgvector`), `redis`, `api`, `web`, `worker`, and `caddy` running; `beat` is **intentionally stopped** until scheduled task review (cost controls, retries, idempotency)
- **Database Role Initialization**: [init-db.sql](../docker/init-db.sql) creates `finsight_app` with `NOLOGIN` instead of a hardcoded password; `apps/api` currently connects with the primary database role until least-privilege roles and RLS enforcement are completed in the hardening branch

---

## Estimated Monthly Cost

| Resource | Spec | Est. Monthly Cost | Notes |
| :--- | :--- | :--- | :--- |
| **EC2 Instance** | `t3.small` (x86, 2 vCPU, 2 GB RAM) or `t4g.small` (ARM) | ~$12 – $15 / mo | Covers all containers + Caddy. |
| **EBS Storage** | 25 GB `gp3` | ~$2.00 / mo | Docker images, Postgres/Redis volumes, and 2 GB swap. |
| **Data Transfer** | First 100 GB/mo outbound | $0.00 / mo | AWS Free Tier includes 100 GB/month internet egress. |
| **DuckDNS + Caddy** | Dynamic DNS + Let's Encrypt TLS | $0.00 / mo | Avoids Elastic IP (~$3.60/mo) and ALB (~$18/mo) costs. |
| **Total** | | **~$14 – $17 / mo** | **$100 credits last ~5–7 months**. |

---

## Step 1: Protect Your $100 Credits (Billing Alarm)

1. Open **AWS Console → Billing and Cost Management → Budgets**.
2. Click **Create budget → Monthly cost budget** (e.g., `$15`).
3. Add your email for alerts so you are notified immediately if usage unexpectedly spikes.

---

## Step 2: Launch an EC2 Instance

1. Go to **EC2 → Launch instance**:
   - **Name**: `finsight-production`
   - **AMI**: **Ubuntu Server 24.04 LTS**
   - **Instance type**: `t3.small` (~$15/mo) or `t4g.small` (~$12/mo)
   - **Key pair**: Create or select an `.pem` SSH key pair
   - **Network / Security Group** — Allow inbound traffic for:
     - `SSH (22)` from **My IP**
     - `HTTP (80)` from **Anywhere (`0.0.0.0/0`)**
     - `HTTPS (443)` from **Anywhere (`0.0.0.0/0`)**
   - **Storage**: `25 GiB` `gp3`
2. Click **Launch instance** and note the **Public IPv4 address**.

---

## Step 3: SSH In & Bootstrap Docker

```bash
ssh -i /path/to/your-key.pem ubuntu@YOUR_EC2_PUBLIC_IP
```

Clone the repository and run the setup script:

```bash
git clone https://github.com/RavonHart/FinSight.git
cd FinSight
bash infrastructure/deployment/ec2-setup.sh
newgrp docker
```

*(The script creates a 2 GB swap file so `next build` and `pip install` won't run out of memory on a 2 GB instance, and installs Docker + Docker Compose.)*

For Redis stability under background forks, also enable memory overcommit on the host:

```bash
sudo sysctl -w vm.overcommit_memory=1
echo "vm.overcommit_memory=1" | sudo tee -a /etc/sysctl.conf
```

---

## Step 4: Configure `.env`

Copy the production template, restrict file permissions, and edit it:

```bash
cp infrastructure/deployment/.env.prod.example .env
chmod 600 .env
nano .env
```

Update at minimum:
1. `POSTGRES_PASSWORD` (and matching passwords in `DATABASE_URL` and `DATABASE_URL_SYNC`)
2. `SUPABASE_JWT_SECRET` (generate with `openssl rand -hex 32`)
3. `OPENAI_API_KEY` and `LLM_API_KEY`
4. Public URL & connection pool settings:
   ```dotenv
   APP_ENV=production
   PORT=8000
   SITE_ADDRESS=finsight-demo.duckdns.org
   NEXT_PUBLIC_API_URL=https://finsight-demo.duckdns.org
   BACKEND_CORS_ORIGINS=["https://finsight-demo.duckdns.org"]
   DB_POOL_SIZE=5
   DB_MAX_OVERFLOW=2
   DB_POOL_TIMEOUT=30
   ```
   *(Point your DuckDNS `A` record to the EC2 Public IPv4 address so Caddy can provision a Let's Encrypt certificate.)*

---

## Step 5: Build & Start the Production Stack

Define the EC2 Compose alias (uses both the base production file and EC2 override):

```bash
alias dc='docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml -f infrastructure/compose/docker-compose.ec2.yml'
```

Start the production stack (leaving `beat` stopped until scheduled task review):

```bash
dc up -d --build postgres redis api worker web caddy
```

Check container health:

```bash
dc ps
curl -fsS https://finsight-demo.duckdns.org/health
```

---

## Useful Operations

- **View logs**:
  ```bash
  dc logs -f api web caddy
  ```
- **Deploy updates** (remember `NEXT_PUBLIC_*` vars are baked into `web` at build time):
  ```bash
  git pull origin main
  dc up -d --build --no-deps api worker web
  ```
- **Private SSH-tunnel mode** (if you temporarily restrict access again):
  Override Caddy ports to `127.0.0.1:8080:80` and connect via:
  ```powershell
  ssh -i "finsight-key.pem" -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8080:127.0.0.1:80 ubuntu@YOUR_EC2_PUBLIC_IP
  ```
- **Stop containers without removing volumes**:
  ```bash
  dc down
  ```

---

## Pending Hardening & Operations Backlog

Security and reliability hardening items are tracked for a dedicated hardening branch before production traffic scales:
- **Authentication**: Separate `access`/`refresh` token type enforcement, JWT audience verification, token revocation on logout/refresh rotation, password reset delivery, and auth rate limiting.
- **Database**: Least-privilege migration, app runtime, and Celery worker roles, reliable RLS context (`get_user_db`), and removal of the legacy hardcoded password in migration `0002` via a forward migration.
- **Application & Containers**: Fix landing page `/health` catch fallback, run backend/Celery containers as non-root, audit dependencies, and validate OpenAI usage quotas/billing.
- **Operations**: Automated Postgres backups + restore drill, logging/monitoring/alerts, Celery Beat task review, CI/CD, and load testing.

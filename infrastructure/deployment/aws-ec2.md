# Deploying FinSight on AWS with $100 Credits

FinSight runs 6 services (`web`, `api`, `worker`, `beat`, `postgres` with `pgvector`, and `redis`).
To stretch **$100 in AWS credits** for **6–12 months**, avoid managed RDS + ElastiCache + ALB + NAT Gateway (~$80–150/month) and run the full stack on a **single EC2 instance** behind **Caddy**.

## Estimated Monthly Cost

| Resource | Spec | Est. Monthly Cost | Notes |
| :--- | :--- | :--- | :--- |
| **EC2 Instance** | `t4g.small` (ARM, 2 vCPU, 2 GB RAM) or `t3.small` (x86, 2 vCPU, 2 GB RAM) | ~$12 – $15 / mo | Covers all 6 containers + Caddy. (`t3.micro` / `t4g.micro` may be Free Tier eligible on new accounts, ~$0–8/mo). |
| **EBS Storage** | 25 GB `gp3` | ~$2.00 / mo | Needed for Docker images, Postgres data, and 2 GB swap. |
| **Data Transfer** | First 100 GB/mo outbound | $0.00 / mo | AWS Free Tier includes 100 GB/month internet egress. |
| **Elastic IP** | 1 attached IPv4 | ~$3.60 / mo | Optional (or use the instance's public IP / DuckDNS). |
| **Total** | | **~$14 – $20 / mo** | **$100 credits last ~5–7 months** (longer with `t3.micro`). |

---

## Step 1: Protect Your $100 Credits (Billing Alarm)

1. Open **AWS Console → Billing and Cost Management → Budgets**.
2. Click **Create budget → Zero spend budget** (or Monthly cost budget set to `$15`).
3. Add your email for alerts so you are notified immediately if usage unexpectedly spikes.

---

## Step 2: Launch an EC2 Instance

1. Go to **EC2 → Launch instance**:
   - **Name**: `finsight-prod`
   - **AMI**: **Ubuntu Server 24.04 LTS** (64-bit Arm if choosing `t4g.small`, or 64-bit x86 if choosing `t3.small`)
   - **Instance type**: `t4g.small` (~$12/mo) or `t3.small` (~$15/mo)
   - **Key pair**: Create or select an `.pem` SSH key pair
   - **Network / Security Group** — Allow inbound traffic for:
     - `SSH (22)` from **My IP**
     - `HTTP (80)` from **Anywhere (`0.0.0.0/0`)**
     - `HTTPS (443)` from **Anywhere (`0.0.0.0/0`)** *(needed if using a custom domain)*
   - **Storage**: `25 GiB` `gp3`
2. Click **Launch instance** and note the **Public IPv4 address**.

---

## Step 3: SSH In & Bootstrap Docker

```bash
ssh -i /path/to/your-key.pem ubuntu@YOUR_EC2_PUBLIC_IP
```

Clone your repository and run the setup script:

```bash
git clone https://github.com/RavonHart/FinSight.git
cd FinSight
bash infrastructure/deployment/ec2-setup.sh
newgrp docker
```

*(The script creates a 2 GB swap file so `next build` and `pip install` won't run out of memory on a 2 GB instance, and installs Docker + Docker Compose.)*

---

## Step 4: Configure `.env`

Copy the production template and edit it:

```bash
cp infrastructure/deployment/.env.prod.example .env
nano .env
```

Update at minimum:
1. `POSTGRES_PASSWORD` (and matching passwords in `DATABASE_URL` and `DATABASE_URL_SYNC`)
2. `SUPABASE_JWT_SECRET` (generate with `openssl rand -hex 32`)
3. `OPENAI_API_KEY` and `LLM_API_KEY`
4. Public URL settings:
   - **Using EC2 IP only (HTTP)**:
     ```dotenv
     SITE_ADDRESS=:80
     NEXT_PUBLIC_API_URL=http://YOUR_EC2_PUBLIC_IP
     BACKEND_CORS_ORIGINS=["http://YOUR_EC2_PUBLIC_IP"]
     ```
   - **Using a domain (Automatic HTTPS via Let's Encrypt)**:
     Point an `A` DNS record for `finsight.yourdomain.com` to `YOUR_EC2_PUBLIC_IP`, then set:
     ```dotenv
     SITE_ADDRESS=finsight.yourdomain.com
     NEXT_PUBLIC_API_URL=https://finsight.yourdomain.com
     BACKEND_CORS_ORIGINS=["https://finsight.yourdomain.com"]
     ```

---

## Step 5: Build & Start the Production Stack

Run from the repository root:

```bash
docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml up -d --build
```

Check container health:

```bash
docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml ps
curl http://localhost/health/ready
```

Open `http://YOUR_EC2_PUBLIC_IP` (or `https://finsight.yourdomain.com`) in your browser.

---

## Useful Operations

- **View logs**:
  ```bash
  docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml logs -f api web
  ```
- **Deploy updates** (remember `NEXT_PUBLIC_*` vars are baked into `web` at build time):
  ```bash
  git pull
  docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml up -d --build
  ```
- **Stop everything to pause compute billing** (you can also Stop the EC2 instance in the AWS Console when not demoing; EBS storage alone is ~$2/mo):
  ```bash
  docker compose --env-file .env -f infrastructure/compose/docker-compose.prod.yml down
  ```

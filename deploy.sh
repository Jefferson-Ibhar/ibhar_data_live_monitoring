#!/usr/bin/env bash
# Deploy / redeploy IBHAR Live Monitoring on a DigitalOcean Droplet (Ubuntu).
#
# First time only, copy your backend env file to the server (from your PC):
#   scp backend/.env root@SERVER_IP:~/ibhar.env
# Then on the server:
#   curl -fsSL https://raw.githubusercontent.com/Jefferson-Ibhar/ibhar_data_live_monitoring/main/deploy.sh | bash
#   (or, once cloned:  bash ~/ibhar_data_live_monitoring/deploy.sh)
#
# Safe to re-run: it updates the code in place, so backend/db.sqlite3 and the env file are kept.
set -euo pipefail

REPO_URL="https://github.com/Jefferson-Ibhar/ibhar_data_live_monitoring.git"
APP_DIR="$HOME/ibhar_data_live_monitoring"
ENV_FILE="$HOME/ibhar.env"   # secrets live here, outside the repo

# 0. Env file must exist (never put secrets in this script)
if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found. From your PC run:  scp backend/.env root@<server-ip>:~/ibhar.env"
  exit 1
fi

# 1. Docker (installs once)
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

# 2. 2GB swap (prevents OOM during the frontend build)
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

# 3. Firewall: SSH, HTTP, React
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 3000/tcp
ufw --force enable
ufw reload

# 4. Get or update the code (keeps ignored files: db.sqlite3, .env)
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR"
  git fetch origin
  git reset --hard origin/main
else
  git clone "$REPO_URL" "$APP_DIR"
  cd "$APP_DIR"
fi

# 5. Backend .env from the persistent copy
cp "$ENV_FILE" backend/.env

# 6. Build and start (migrations + Supabase setup run automatically on backend start)
docker compose up -d --build --remove-orphans

# 7. Wait for the backend to answer (up to 3 minutes) instead of a fixed sleep
echo "Waiting for backend to become healthy..."
for i in $(seq 1 36); do
  if curl -fsS http://localhost:8000/api/health/ >/dev/null 2>&1; then
    echo "Backend is up."
    break
  fi
  if [ "$i" -eq 36 ]; then
    echo "Backend did not become healthy. Recent logs:"
    docker compose logs --tail=80 backend
    exit 1
  fi
  sleep 5
done

# 8. Initial data refresh (AWS cost snapshot + subscription balances)
docker compose exec -T backend python manage.py refresh_aws_costs --force || echo "WARNING: AWS cost refresh failed"
docker compose exec -T backend python manage.py refresh_subscriptions --force || echo "WARNING: subscription refresh failed"

# 9. Scheduled refreshes (AWS twice daily at 06:00/18:00 IST, subscriptions every 2h); installed once
CRON_MARK="# ibhar-refresh"
if ! crontab -l 2>/dev/null | grep -q "$CRON_MARK"; then
  ( crontab -l 2>/dev/null
    echo "30 0,12 * * * cd $APP_DIR && docker compose exec -T backend python manage.py refresh_aws_costs >> /var/log/ibhar_refresh.log 2>&1 $CRON_MARK"
    echo "0 */2 * * * cd $APP_DIR && docker compose exec -T backend python manage.py refresh_subscriptions >> /var/log/ibhar_refresh.log 2>&1 $CRON_MARK"
  ) | crontab -
fi

# 10. Remove old images so the disk doesn't fill up
docker image prune -f >/dev/null

# 11. Access URLs
SERVER_IP=$(curl -s --max-time 5 ifconfig.me || hostname -I | awk '{print $1}')
echo "=========================================================="
echo "Deployment Complete! Open either of these links in browser:"
echo "👉 http://${SERVER_IP}/live"
echo "👉 http://${SERVER_IP}:3000/live"
echo "=========================================================="

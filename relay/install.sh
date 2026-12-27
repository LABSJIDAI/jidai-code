#!/usr/bin/env bash
# Installs the relay on this machine, or brings it up to date. On the Azure machine (Ubuntu or Debian), in this folder:
#
#   sudo ./install.sh relay.example.com you@example.com
#
# The address is for Let's Encrypt, which writes to it when a certificate is about to run out. What is made up here (a password for the
# database, the key of the certificate account) is kept in .env in this folder, which only root can read.
set -euo pipefail
cd "$(dirname "$0")"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo "$1" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "Run it with sudo."
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi
DOMAIN=${1:-${RELAY_DOMAIN:-}} EMAIL=${2:-${ACME_EMAIL:-}}
[ -n "$DOMAIN" ] && [ -n "$EMAIL" ] || { sed -n '2,8p' "$(basename "$0")" | sed 's/^# \{0,1\}//'; exit 1; }

say "Looking at this machine"
command -v apt-get >/dev/null || fail "This script knows Ubuntu and Debian only."
machine=$(curl -sf --max-time 5 -H 'Metadata: true' 'http://169.254.169.254/metadata/instance/compute?api-version=2021-02-01') || fail "This isn't an Azure machine, or it can't reach Azure's own service at 169.254.169.254."
field() { printf %s "$machine" | grep -o "\"$1\":\"[^\"]*\"" | head -1 | cut -d'"' -f4; }
SUBSCRIPTION=${AZURE_SUBSCRIPTION:-$(field subscriptionId)} GROUP=${AZURE_RESOURCE_GROUP:-$(field resourceGroupName)}
curl -sf --max-time 10 -H 'Metadata: true' 'http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fmanagement.azure.com%2F' >/dev/null || fail "This machine has no identity yet. Run azure.sh first (README.md, step 2)."
if ! docker compose ps --status running 2>/dev/null | grep -q relay; then
  for port in 80 443; do
    busy=$(ss -Hltnp "sport = :$port" | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | sort -u | tr '\n' ' ') || true # nobody is what we want
    [ -z "$busy" ] || fail "Port $port is taken by: $busy. The relay needs 80 and 443 for itself."
  done
fi
[ "$(df --output=avail -m . | tail -1)" -gt 8000 ] || fail "Less than 8 GB are free on this disk; building needs about that."

if ! docker compose version >/dev/null 2>&1; then
  say "Installing Docker"
  apt-get update -q && apt-get install -y -q docker.io docker-compose-v2 || fail "Docker's compose is not in this system's packages. Install it from https://docs.docker.com/engine/install/ and run this again."
fi

say "Building the relay (10 to 20 minutes the first time)"
memory=$(awk '/MemTotal/ {m=$2} /SwapTotal/ {s=$2} END {print int((m+s)/1024)}' /proc/meminfo)
if [ "$memory" -lt 3500 ]; then
  echo "This machine has $memory MB of memory. It gets 4 GB more from the disk (/swapfile-relay), only until it is built."
  [ -f /swapfile-relay ] || { fallocate -l 4G /swapfile-relay && chmod 600 /swapfile-relay && mkswap -q /swapfile-relay; }
  swapon /swapfile-relay
  trap 'swapoff /swapfile-relay && rm -f /swapfile-relay' EXIT
fi
docker build -t jidai-relay .

say "Writing the settings"
umask 077
[ -n "${DATABASE_PASSWORD:-}" ] || DATABASE_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
[ -n "${ACME_ACCOUNT_KEY_JWK:-}" ] || ACME_ACCOUNT_KEY_JWK=$(docker run --rm jidai-relay account-key)
cat >.env.new <<EOF
RELAY_DOMAIN='$DOMAIN'
ACME_EMAIL='$EMAIL'
AZURE_SUBSCRIPTION='$SUBSCRIPTION'
AZURE_RESOURCE_GROUP='$GROUP'
DATABASE_PASSWORD='$DATABASE_PASSWORD'
ACME_ACCOUNT_KEY_JWK='$ACME_ACCOUNT_KEY_JWK'
EOF
# What somebody has added by hand stays.
[ ! -f .env ] || grep -vE '^(RELAY_DOMAIN|ACME_EMAIL|AZURE_SUBSCRIPTION|AZURE_RESOURCE_GROUP|DATABASE_PASSWORD|ACME_ACCOUNT_KEY_JWK)=' .env >>.env.new || true
mv .env.new .env
# The document that says who is asking names its own address.
sed -i "s#https://[^/\"]*/oauth/client.json#https://$DOMAIN/oauth/client.json#; s#https://[^/\"]*/icon.png#https://$DOMAIN/icon.png#" site/oauth/client.json
docker build -q -t jidai-relay . >/dev/null

say "Trying to write in the DNS zone"
docker run --rm --network host --entrypoint /usr/local/bin/azure-dns -e AZURE_SUBSCRIPTION="$SUBSCRIPTION" -e AZURE_RESOURCE_GROUP="$GROUP" -e AZURE_DNS_ZONE="$DOMAIN" jidai-relay create "_acme-challenge.trial.$DOMAIN" trial
docker run --rm --network host --entrypoint /usr/local/bin/azure-dns -e AZURE_SUBSCRIPTION="$SUBSCRIPTION" -e AZURE_RESOURCE_GROUP="$GROUP" -e AZURE_DNS_ZONE="$DOMAIN" jidai-relay delete "_acme-challenge.trial.$DOMAIN" trial
echo "It can."

say "Starting"
systemctl enable --now docker >/dev/null 2>&1 || true
docker compose up -d
echo "The first certificate takes a few minutes. Look with:  ./check.sh $DOMAIN"

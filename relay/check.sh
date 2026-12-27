#!/usr/bin/env bash
# Says whether the relay can be used, from any computer:   ./check.sh relay.example.com
# Needs curl and dig. It only looks; it changes nothing.
DOMAIN=${1:?"which relay? ./check.sh relay.example.com"}
bad=0
good() { printf '  ∙•●  %s\n' "$1"; }
wrong() { printf '  ∙•○  %s\n       %s\n' "$1" "$2"; bad=1; }
echo "$DOMAIN"

servers=$(dig +short NS "$DOMAIN" | tr '\n' ' ')
if [ -n "$servers" ]; then good "Its zone is known: $servers"; else wrong "Its zone isn't known yet." "Add the four NS records where the domain was bought (azure.sh prints them). It can take an hour."; fi
address=$(dig +short A "$DOMAIN" | tail -1)
if [ -n "$address" ]; then good "It leads to $address"; else wrong "It leads nowhere." "Run azure.sh, which writes the two address records."; fi
other=$(dig +short A "some-route.some-name.$DOMAIN" | tail -1)
if [ -n "$address" ] && [ "$other" = "$address" ]; then good "So does every name under it"; else wrong "Names under it lead to ${other:-nowhere}." "The zone needs an address record named *."; fi

if [ -n "$address" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://$DOMAIN/health")
  if [ "$code" = 200 ]; then good "The relay runs"; else wrong "Nothing answers on port 80 (${code})." "On the machine: docker compose ps, docker compose logs relay. In Azure: are ports 80 and 443 open?"; fi
  if curl -s --max-time 10 "https://$DOMAIN/health" >/dev/null; then good "Its certificate is good"; else wrong "Its certificate isn't there yet: $(curl -sS --max-time 10 "https://$DOMAIN/health" 2>&1 >/dev/null | head -1)" "It takes a few minutes after the first start. Longer: docker compose logs relay | grep -i acme"; fi
  if curl -s --max-time 10 "https://$DOMAIN/oauth/client.json" | grep -q "\"client_id\": \"https://$DOMAIN/oauth/client.json\""; then good "It says who jidai-code is"; else wrong "The document for MCP servers isn't there." "It is site/oauth/client.json; run install.sh again."; fi
fi
if [ $bad = 0 ]; then echo "Ready: pair a phone in jidai-code, Settings › Pairing, with remote access on."; else exit 1; fi

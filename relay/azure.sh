#!/usr/bin/env bash
# Prepares Azure for the relay. Run it where you are signed in to Azure, simplest in the Cloud Shell (the >_ sign at the top of portal.azure.com):
#
#   ./azure.sh VM_NAME RESOURCE_GROUP relay.example.com
#
# It gives the machine an identity of its own, makes a DNS zone for the relay's name alone, lets the machine write in that zone and nowhere else,
# points the name at the machine, and opens ports 80 and 443. It can be run again; what is there stays. It deletes nothing.
set -euo pipefail
[ $# -eq 3 ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
VM=$1 GROUP=$2 DOMAIN=$3
say() { printf '\n==> %s\n' "$1"; }

say "Looking for the machine"
ADDRESS=$(az vm show -d -g "$GROUP" -n "$VM" --query publicIps -o tsv)
[ -n "$ADDRESS" ] || { echo "$VM has no public address. Give it one in the portal (Networking) and run this again." >&2; exit 1; }
ADDRESS=${ADDRESS%%,*}
KIND=$(az network public-ip list --query "[?ipAddress=='$ADDRESS'].publicIPAllocationMethod | [0]" -o tsv)
if [ "$KIND" = Dynamic ]; then
  echo "The address $ADDRESS can change when the machine is stopped. In the portal: the address › Configuration › Static. Then run this again." >&2
  exit 1
fi
echo "$VM at $ADDRESS"

say "Giving it an identity of its own"
az vm identity assign -g "$GROUP" -n "$VM" -o none
IDENTITY=$(az vm show -g "$GROUP" -n "$VM" --query identity.principalId -o tsv)

say "Making the zone $DOMAIN"
az network dns zone show -g "$GROUP" -n "$DOMAIN" -o none 2>/dev/null || az network dns zone create -g "$GROUP" -n "$DOMAIN" -o none
ZONE=$(az network dns zone show -g "$GROUP" -n "$DOMAIN" --query id -o tsv)
# While a certificate is renewed a name can be away for some seconds. Nobody should remember that for long.
az network dns record-set soa update -g "$GROUP" -z "$DOMAIN" --minimum-ttl 30 -o none
for name in @ '*'; do
  have=$(az network dns record-set a show -g "$GROUP" -z "$DOMAIN" -n "$name" --query "ARecords[].ipv4Address" -o tsv 2>/dev/null || true)
  [ "$have" = "$ADDRESS" ] && continue
  if [ -n "$have" ]; then
    echo "$name.$DOMAIN points to $have, not to $ADDRESS. Change it in the portal if this is the new machine, and run this again." >&2
    exit 1
  fi
  az network dns record-set a add-record -g "$GROUP" -z "$DOMAIN" -n "$name" -a "$ADDRESS" --ttl 300 -o none
done

say "Letting the machine write in that zone, and nowhere else"
if [ "$(az role assignment list --assignee "$IDENTITY" --scope "$ZONE" --query "length([?roleDefinitionName=='DNS Zone Contributor'])" -o tsv)" = 0 ]; then
  # A new identity takes a moment to be known everywhere.
  for try in 1 2 3 4 5 6; do
    az role assignment create --assignee-object-id "$IDENTITY" --assignee-principal-type ServicePrincipal --role "DNS Zone Contributor" --scope "$ZONE" -o none && break
    [ "$try" -lt 6 ] || exit 1
    sleep 10
  done
fi

say "Opening ports 80 and 443"
az vm open-port -g "$GROUP" -n "$VM" --port 80,443 --priority 900 -o none

say "Done in Azure. One thing is left, where the domain was bought:"
PARENT=${DOMAIN#*.} NAME=${DOMAIN%%.*}
echo "In the DNS settings of $PARENT add these four records. Everything else about $PARENT stays as it is."
echo
az network dns zone show -g "$GROUP" -n "$DOMAIN" --query nameServers -o tsv | while read -r server; do printf '  type NS   name %s   value %s\n' "$NAME" "$server"; done
echo
echo "Then, on the machine:  sudo ./install.sh $DOMAIN YOUR_EMAIL"

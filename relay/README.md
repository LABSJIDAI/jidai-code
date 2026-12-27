# The relay

When a phone is paired with jidai-code from outside the house, the two meet on this machine. It is
[OpenTunnel](https://github.com/anomalyco/opentunnel) (MIT), built from its source at one commit, with our own page and settings. It hands
encrypted traffic on. The key stays on the computer jidai-code runs on, so the relay can't read what passes.

Pairing in the same network needs none of this. jidai-code comes with ours, `relay.openjidai.com`. What follows is how that one was set up, and how you set up one of your own.

It also serves the small document that tells MCP servers who is asking (`site/oauth/client.json`).

## What you need

- A domain of yours, and access to its DNS settings where you bought it. The relay takes one name under it; below that is `relay.example.com`.
- A Linux machine on Azure: Ubuntu 24.04, 2 processors, 4 GB of memory, 30 GB of disk, a **static** public address. Nothing else may use its ports 80
  and 443. Give it one of its own: it is open to everybody, and whatever else you run shouldn't be. This makes one, in a group of its own (about 35 dollars a
  month in December 2026, and the traffic):

  ```bash
  az group create -n relay -l swedencentral
  az vm create -g relay -n relay-1 --image Canonical:ubuntu-24_04-lts:server:latest --size Standard_B2als_v2 --admin-username YOU --generate-ssh-keys \
    --public-ip-sku Standard --public-ip-address-allocation static --os-disk-size-gb 32 --storage-sku StandardSSD_LRS
  ```

  It leaves port 22 open to everybody. Narrow that down to where you sign in from, in the portal under Networking.
- Your Azure account may assign roles in that resource group ("Owner" or "User Access Administrator").

## Three steps

**1. Bring this folder to Azure.** In the portal open the Cloud Shell (the `>_` sign at the top, choose Bash). With its upload button send
`relay.tar.gz`, which this makes on your Mac, run in the folder of jidai-code:

```bash
tar -czf ~/Desktop/relay.tar.gz relay
```

**2. Prepare Azure**, still in the Cloud Shell. `VM_NAME` and `RESOURCE_GROUP` are those of your machine:

```bash
tar -xzf relay.tar.gz && ./relay/azure.sh VM_NAME RESOURCE_GROUP relay.example.com
```

It ends with four lines to enter where you bought the domain: records of type `NS` for that one name. Nothing else about the domain changes. Then send the
folder on to the machine (with your own way of signing in to it):

```bash
scp relay.tar.gz USER@MACHINE_ADDRESS:
```

**3. Install it**, on the machine. The address is for Let's Encrypt, which writes to it when a certificate is about to run out:

```bash
tar -xzf relay.tar.gz && cd relay && sudo ./install.sh relay.example.com YOUR_EMAIL
```

That takes 10 to 20 minutes, most of it building. Look at the result from your Mac, in the folder of jidai-code:

```bash
./relay/check.sh relay.example.com
```

When it says "Ready", tell the app where the relay is, in `app/addresses.json`, and build it (`app/build.sh`):

```json
"relay": "https://relay.example.com",
"identity": "https://relay.example.com/oauth/client.json",
```

Only name a relay under a domain that is yours. Whoever owns that name is whom the app goes to. An app that is built already takes another
relay from the variable `OPENTUNNEL_API`, but doesn't show the switch for it.

## Looking after it

| What                         | How                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is it well?                  | `./check.sh relay.example.com` from anywhere                                                                                                                                          |
| What does it say?            | on the machine, in this folder: `sudo docker compose logs --tail 100 relay`                                                                                                           |
| Stop, start                  | `sudo docker compose stop`, `sudo docker compose up -d`                                                                                                                               |
| A newer version of the relay | change `OPENTUNNEL_COMMIT` in `Dockerfile`, then `sudo ./install.sh` again                                                                                                            |
| Updates of the system        | Ubuntu installs security updates by itself. It has to be started again now and then: `sudo reboot`                                                                                    |
| A copy of the data           | `sudo docker compose exec database sh -c 'mysqldump -u opentunnel -p"$MYSQL_PASSWORD" --no-tablespaces opentunnel' > relay.sql`. If it is lost, every computer has to be paired again |

`.env` holds a made-up password for the database and the key of the certificate account. Only root can read it. Don't send it to anybody.

## What to know

- **It is open.** Whoever has the app may ask for a name here, without an account, because the app is open source and can't keep a secret. One address gets
  five names at once and ten an hour (`CREATE_RATE_BURST`, `CREATE_RATE_PER_HOUR` in `.env`). Somebody could still use it to put a page of their own under
  `….relay.example.com`. Set a spending alert in Azure, since outgoing traffic costs money.
- **Fifty new computers a week.** Let's Encrypt gives out that many certificates for one domain, and each computer that pairs from outside needs one. Renewals
  don't count. For more, ask Let's Encrypt for a higher limit, or use another issuer with `ACME_URL` in `.env`, and `ACME_EAB_KID` and `ACME_EAB_HMAC_KEY` if it
  gives you those.
- **When it is down,** pairing works in the same network only. The app says so.
- **While a certificate is renewed** (every few weeks), that one computer's name can be away for some seconds. The app connects again by itself.

## What was tried, and what wasn't

On 27 December 2026 all of the above, once: a new machine in Azure, `azure.sh`, the four records at Cloudflare, `install.sh` (seven minutes) and a certificate from Let's
Encrypt, which was there after half a minute. The DNS program is also tried against a stand-in for Azure (`test/relay.test.ts`).

Not tried: a renewal, many computers at once, and how it bears an attack. To try a change without using up the number of certificates Let's Encrypt gives out, put
`ACME_URL='https://acme-staging-v02.api.letsencrypt.org/directory'` into `.env`; nobody trusts those, and before the real ones the database has to be emptied
(`sudo docker compose down -v`).

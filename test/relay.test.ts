import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

const root = path.join(import.meta.dirname, "..")
const zone = "relay.example.com"

/** As much of Azure as the relay's DNS program meets: a token for the machine, and TXT records that carry a tag. */
const records = new Map<string, { values: string[]; tag: number }>()
const seen: string[] = []
let conflicts = 0
let identity = true
const azure = createServer(async (request, response) => {
  const url = new URL(request.url!, "http://azure")
  const say = (code: number, body?: unknown) =>
    response.writeHead(code).end(body === undefined ? "" : JSON.stringify(body))
  if (url.pathname.startsWith("/metadata/")) {
    if (!identity) return say(400, { error: "invalid_request" })
    return say(request.headers.metadata === "true" ? 200 : 400, { access_token: "token-of-the-machine" })
  }
  if (request.headers.authorization !== "Bearer token-of-the-machine") return say(401, { error: { message: "who?" } })
  const prefix = `/subscriptions/sub/resourceGroups/group/providers/Microsoft.Network/dnsZones/${zone}/TXT/`
  if (!url.pathname.startsWith(prefix)) return say(404, { error: { message: "no such zone" } })
  const name = url.pathname.slice(prefix.length)
  const have = records.get(name)
  if (request.method === "GET")
    return have
      ? say(200, { etag: String(have.tag), properties: { TXTRecords: have.values.map((v) => ({ value: [v] })) } })
      : say(404, {})
  seen.push(request.method!)
  if (conflicts > 0) {
    conflicts--
    return say(412, { message: "changed in between" })
  }
  const fits = have ? request.headers["if-match"] === String(have.tag) : request.headers["if-none-match"] === "*"
  if (!fits) return say(412, { message: "changed in between" })
  if (request.method === "DELETE") {
    records.delete(name)
    return say(200)
  }
  const body = JSON.parse(await text(request))
  records.set(name, {
    values: body.properties.TXTRecords.map((r: { value: string[] }) => r.value.join("")),
    tag: Math.random(),
  })
  say(200, {})
})

async function text(request: IncomingMessage) {
  let out = ""
  for await (const chunk of request) out += chunk
  return out
}

let env: NodeJS.ProcessEnv
before(async () => {
  await new Promise<void>((done) => azure.listen(0, "127.0.0.1", done))
  const at = `http://127.0.0.1:${(azure.address() as AddressInfo).port}`
  // macOS has neither; the relay's image has both. A folder is as good a lock for the test.
  const bin = mkdtempSync(path.join(tmpdir(), "jidai-relay-"))
  for (const [name, body] of [
    ["flock", "#!/bin/sh\nexit 0\n"],
    ["sha256sum", "#!/bin/sh\nexec shasum -a 256\n"],
  ] as const)
    if (!["/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"].some((dir) => existsSync(path.join(dir, name)))) {
      writeFileSync(path.join(bin, name), body)
      chmodSync(path.join(bin, name), 0o755)
    }
  env = {
    ...process.env,
    PATH: `${process.env.PATH}:${bin}`,
    AZURE_SUBSCRIPTION: "sub",
    AZURE_RESOURCE_GROUP: "group",
    AZURE_DNS_ZONE: zone,
    AZURE_IDENTITY_URL: `${at}/metadata/identity/oauth2/token`,
    AZURE_MANAGEMENT_URL: at,
  }
})
after(() => azure.close())

function dns(...args: string[]) {
  return new Promise<{ code: number | null; said: string }>((done) => {
    const child = spawn("sh", [path.join(root, "relay/server/azure-dns"), ...args], { env })
    let said = ""
    child.stderr.on("data", (chunk) => (said += chunk))
    child.on("close", (code) => done({ code, said }))
  })
}

describe("the relay's DNS program for Azure", () => {
  const host = `_acme-challenge.abc.${zone}`

  test("holds two values for one name, asked for at the same time, and takes away only what it is told to", async () => {
    const both = await Promise.all([dns("create", host, "first"), dns("create", host, "second")])
    assert.deepEqual(
      both.map((r) => [r.code, r.said]),
      [
        [0, ""],
        [0, ""],
      ],
    )
    assert.deepEqual(records.get("_acme-challenge.abc")!.values.sort(), ["first", "second"])
    assert.equal((await dns("delete", host, "first")).code, 0)
    assert.deepEqual(records.get("_acme-challenge.abc")!.values, ["second"])
    assert.equal((await dns("delete", host, "second")).code, 0)
    assert.equal(records.has("_acme-challenge.abc"), false)
  })

  test("does nothing twice", async () => {
    await dns("create", host, "same")
    seen.length = 0
    assert.equal((await dns("create", host, "same")).code, 0)
    assert.equal((await dns("delete", host, "never there")).code, 0)
    assert.deepEqual(seen, [])
    await dns("delete", host, "same")
    assert.equal((await dns("delete", host, "same")).code, 0)
  })

  test("asks again when somebody else changed the name in between", async () => {
    conflicts = 1
    assert.equal((await dns("create", host, "value")).code, 0)
    assert.deepEqual(records.get("_acme-challenge.abc")!.values, ["value"])
    await dns("delete", host, "value")
  })

  test("writes in its own zone only, and says what is missing", async () => {
    const other = await dns("create", "_acme-challenge.example.com", "value")
    assert.equal(other.code, 2)
    assert.match(other.said, /is not in the zone/)
    identity = false
    const nobody = await dns("create", host, "value")
    identity = true
    assert.equal(nobody.code, 1)
    assert.match(nobody.said, /no identity/)
  })
})

test("the document that says who is asking fits the app, and no relay is named that isn't there", () => {
  const addresses = JSON.parse(readFileSync(path.join(root, "app/addresses.json"), "utf8"))
  const document = JSON.parse(readFileSync(path.join(root, "relay/site/oauth/client.json"), "utf8"))
  // Both or none: somebody who runs a relay enters them together (relay/README.md).
  assert.equal(addresses.identity, addresses.relay && `${addresses.relay}/oauth/client.json`)
  assert.equal(document.client_id, "https://relay.example.com/oauth/client.json", "install.sh puts the real name in")
  assert.equal(document.client_uri, addresses.home)
  assert.ok(existsSync(path.join(root, "relay/site", new URL(document.logo_uri).pathname)))
})

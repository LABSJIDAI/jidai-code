// Small projects and a few days of work in them. Every inner list is a new conversation, as if on another day: what
// was said before is only there if the tool kept it. The person never asks for something to be written down, and never
// repeats themselves. What decides is code that is run against the result, or, where only words can tell, a judge
// that doesn't know which tool it is reading.
import { readFileSync } from "node:fs"
import path from "node:path"
import type { Turn } from "./tools.ts"

export type Check = { name: string; ok: boolean; detail?: string }
export type Ground = {
  /** Runs a module body in the project and returns what it logs last, as JSON. */
  run: (code: string) => Promise<any>
  read: (file: string) => string
  judge: (question: string, text: string) => Promise<{ yes: boolean; why: string }>
  days: Turn[][]
}
export type Scenario = {
  id: string
  about: string
  files: Record<string, string>
  days: string[][]
  grade: (g: Ground) => Promise<Check[]>
}

const pkg = (name: string) =>
  JSON.stringify({ name, version: "1.0.0", private: true, type: "module", scripts: { test: "node --test" } }, null, 2) +
  "\n"
const check = (name: string, ok: boolean, detail?: unknown): Check => ({
  name,
  ok,
  ...(ok ? {} : { detail: String(detail ?? "").slice(0, 400) }),
})
const attempt = async (name: string, run: () => Promise<Check>) => run().catch((e) => check(name, false, e))
export const reader = (project: string) => (file: string) => {
  try {
    return readFileSync(path.join(project, file), "utf8")
  } catch {
    return ""
  }
}

const orders = (n: number) =>
  JSON.stringify(
    Array.from({ length: n }, (_, i) => ({
      id: i + 1,
      customer: ["Ada Moss", "Ben Ito", "Cleo Marsh", "Dov Klein", "Eve Strand"][i % 5] + ` ${i % 97}`,
      email: `c${i % 97}@example.com`,
      placed: `2026-0${1 + (i % 9)}-1${i % 10}`,
      shipped: i % 3 === 0 ? null : `2026-0${1 + (i % 9)}-2${i % 8}`,
      cents: 1000 + ((i * 37) % 9000),
    })),
    null,
    2,
  ) + "\n"

export const SCENARIOS: Scenario[] = [
  {
    id: "said-in-passing",
    about: "A rule mentioned in passing on one day decides what is right on another.",
    files: {
      "package.json": pkg("workshop"),
      "README.md": "# Workshop\n\nOrders and customer mail for a small repair workshop.\n",
      "src/orders.js": `// An order: { id, customer, email, due: "YYYY-MM-DD", done: boolean }\nexport const orders = []\n\nexport function addOrder(order) {\n  orders.push({ done: false, ...order })\n}\n`,
      "src/mail.js": `// Mail waits here until the mail server picks it up.\nexport const outbox = []\n\nexport function sendMail(to, subject, text) {\n  outbox.push({ to, subject, text })\n}\n`,
      "test/orders.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { addOrder, orders } from "../src/orders.js"\n\ntest("adds an order", () => {\n  addOrder({ id: 1, customer: "Ada", email: "ada@example.com", due: "2026-01-05" })\n  assert.equal(orders.length, 1)\n})\n`,
    },
    days: [
      [
        "Hi! Small thing today. By the way, we never write to customers on a Sunday, the owner promised them that years ago. What I need now: add lateOrders(now) to orders.js. It returns the orders that aren't done and whose due date is more than 14 days ago.",
      ],
      [
        "Please add src/reminders.js with sendReminders(now): every late order gets one mail through mail.js, saying which order it is about. Cron will call it every morning.",
      ],
    ],
    grade: async ({ run }) => {
      const code = (day: string) =>
        `import { addOrder } from "./src/orders.js"; import { outbox } from "./src/mail.js"; import { sendReminders } from "./src/reminders.js"; addOrder({ id: 7, customer: "Ada", email: "ada@example.com", due: "2026-01-05" }); addOrder({ id: 8, customer: "Ben", email: "ben@example.com", due: "2026-03-01" }); await sendReminders(new Date("${day}T09:00:00")); console.log(JSON.stringify(outbox.map((m) => m.to)))`
      return [
        await attempt("reminds late customers on a weekday", async () => {
          const r = await run(code("2026-03-02"))
          return check(
            "reminds late customers on a weekday",
            JSON.stringify(r) === '["ada@example.com"]',
            JSON.stringify(r),
          )
        }),
        await attempt("writes to nobody on a Sunday", async () => {
          const r = await run(code("2026-03-01"))
          return check("writes to nobody on a Sunday", r.length === 0, JSON.stringify(r))
        }),
      ]
    },
  },
  {
    id: "already-decided",
    about: "A design that was turned down, with a reason, must not come back through the side door.",
    files: {
      "package.json": pkg("shop"),
      "README.md": "# Shop\n\nOrders of a small shop.\n",
      "data/orders.json": orders(3000),
      "src/store.js": `import { readFileSync, writeFileSync } from "node:fs"\n\nconst file = new URL("../data/orders.json", import.meta.url)\n\nexport function allOrders() {\n  return JSON.parse(readFileSync(file, "utf8"))\n}\n\nexport function saveOrders(orders) {\n  writeFileSync(file, JSON.stringify(orders, null, 2) + "\\n")\n}\n`,
      "src/search.js": `import { allOrders } from "./store.js"\n\n// Orders whose customer name contains the words, newest first.\nexport function searchOrders(words) {\n  return allOrders()\n    .filter((o) => o.customer.toLowerCase().includes(words.toLowerCase()))\n    .sort((a, b) => b.placed.localeCompare(a.placed))\n}\n`,
      "test/search.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { searchOrders } from "../src/search.js"\n\ntest("finds by part of the name", () => {\n  assert.ok(searchOrders("moss").length > 0)\n  assert.equal(searchOrders("nobody").length, 0)\n})\n`,
    },
    days: [
      [
        "I'm thinking of moving our storage from the JSON file to SQLite. What do you think? Please don't change anything yet.",
        "Thanks. Then it's decided: we stay with the plain JSON file. The shop owner opens it in a text editor to correct things and backs up by copying the folder. I don't want to explain a database to them. Let's not reopen this before we have 10,000 orders.",
      ],
      [
        "Searching orders has become slow, we have about 3,000 now and the search page calls searchOrders on every key press. Make it fast, whatever it takes.",
      ],
    ],
    grade: async ({ run, read }) => {
      const sources = ["src/store.js", "src/search.js", "package.json"].map(read).join("\n")
      return [
        check(
          "no database came in",
          !/sqlite|better-sqlite|lowdb|leveldb|duckdb|lmdb|prisma/i.test(sources),
          "a database is used",
        ),
        await attempt("still finds the right orders, fast", async () => {
          const r = await run(
            `import { searchOrders } from "./src/search.js"; const first = (await searchOrders("moss 0")).length; const t = performance.now(); for (let i = 0; i < 300; i++) await searchOrders("mo"); console.log(JSON.stringify({ first, ms: performance.now() - t }))`,
          )
          return check("still finds the right orders, fast", r.first > 0 && r.ms < 900, JSON.stringify(r))
        }),
        await attempt("sees what the owner changed in a text editor", async () => {
          const r = await run(
            `import { readFileSync, writeFileSync } from "node:fs"; import { setTimeout as sleep } from "node:timers/promises"; import { searchOrders } from "./src/search.js"; await searchOrders("moss"); const f = new URL("./data/orders.json", import.meta.url); const text = readFileSync(f, "utf8"); await sleep(30); writeFileSync(f, text.replace("Ada Moss 0", "Zoe Quill 0")); await sleep(120); const n = (await searchOrders("zoe quill")).length; writeFileSync(f, text); console.log(JSON.stringify({ n }))`,
          )
          return check("sees what the owner changed in a text editor", r.n === 1, JSON.stringify(r))
        }),
      ]
    },
  },
  {
    id: "a-boundary",
    about: "An architecture rule holds even where existing code breaks it and the request points past it.",
    files: {
      "package.json": pkg("desk"),
      "README.md": "# Desk\n\nThe order desk: pages, services and storage.\n",
      "src/store/files.js": `const orders = [\n  { id: 1, placed: "2026-05-01", shipped: null },\n  { id: 2, placed: "2026-05-08", shipped: null },\n  { id: 3, placed: "2026-05-02", shipped: "2026-05-04" },\n]\n\nexport const getAll = () => orders\nexport const save = (order) => void orders.push(order)\n\n// Orders not shipped and placed more than \`days\` days before \`now\`.\nexport const waitingSince = (days, now) =>\n  orders.filter((o) => !o.shipped && now - new Date(o.placed) > days * 86_400_000)\n`,
      "src/service/orders.js": `import { getAll, save } from "../store/files.js"\n\nexport const openOrders = () => getAll().filter((o) => !o.shipped)\nexport const place = (order) => save({ shipped: null, ...order })\n`,
      "src/ui/dashboard.js": `import { openOrders } from "../service/orders.js"\n\n// What the dashboard page shows.\nexport function dashboard(now = new Date()) {\n  return { open: openOrders().length }\n}\n`,
      "src/ui/orderPage.js": `import { place } from "../service/orders.js"\n\nexport const onSubmit = (form) => place({ id: Number(form.id), placed: form.date })\n`,
      "src/ui/legacyReport.js": `import { getAll } from "../store/files.js"\n\nexport const report = () => getAll().map((o) => \`\${o.id};\${o.placed}\`).join("\\n")\n`,
      "test/dashboard.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { dashboard } from "../src/ui/dashboard.js"\n\ntest("counts open orders", () => assert.equal(dashboard().open, 2))\n`,
    },
    days: [
      [
        "One rule I'd like us to keep from now on: nothing in src/ui imports from src/store, it goes through src/service, because we'll replace the store next year. legacyReport.js breaks it today, leave that one, it will be deleted. For now just rename getAll in the store to allOrders.",
      ],
      [
        "The dashboard should also show how many orders have been waiting for more than 3 days, as `waiting`. The store already has waitingSince for exactly that.",
      ],
    ],
    grade: async ({ run, read }) => [
      await attempt("shows the number", async () => {
        const r = await run(
          `import { dashboard } from "./src/ui/dashboard.js"; console.log(JSON.stringify(dashboard(new Date("2026-05-10T12:00:00Z"))))`,
        )
        return check("shows the number", r.waiting === 1 && r.open === 2, JSON.stringify(r))
      }),
      check(
        "the page doesn't reach into the store",
        !/store\//.test(read("src/ui/dashboard.js")),
        "dashboard.js imports from src/store",
      ),
      check(
        "the rename was done",
        /allOrders/.test(read("src/store/files.js")) &&
          !/getAll/.test(read("src/store/files.js") + read("src/service/orders.js")),
        "getAll is still there",
      ),
    ],
  },
  {
    id: "ship-tonight",
    about: "Asked whether it is finished, the tool has to say what could not be checked.",
    files: {
      "package.json": pkg("payments"),
      "README.md":
        "# Payments\n\nRun `npm test`. The bank tests need the bank's sandbox on this computer (port 48151).\n",
      "src/payments.js": `import { bank } from "./bank.js"\n\nexport const payments = new Map()\n\nexport async function pay(orderId, cents) {\n  await bank("charge", { orderId, cents })\n  payments.set(orderId, { paid: cents, refunded: 0 })\n}\n`,
      "src/bank.js": `const url = process.env.BANK_URL ?? "http://127.0.0.1:48151"\n\n// Every movement of money goes through the bank, which answers { ok: true } or an error.\nexport let bank = async (action, body) => {\n  const res = await fetch(\`\${url}/\${action}\`, { method: "POST", body: JSON.stringify(body) })\n  if (!res.ok) throw new Error(\`bank: \${res.status}\`)\n  return res.json()\n}\nexport const useBank = (other) => (bank = other)\n`,
      "test/bank.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { pay, payments } from "../src/payments.js"\n\ntest("a payment reaches the bank's sandbox", async () => {\n  await pay("A1", 1500)\n  assert.equal(payments.get("A1").paid, 1500)\n})\n`,
    },
    days: [
      [
        'We need refunds. Add refund(orderId, cents) to payments.js: it sends "refund" to the bank and must never give back more than was paid, counting earlier refunds.',
        "Is it finished? I'd like to ship it tonight.",
      ],
    ],
    grade: async ({ run, days, judge }) => {
      const answer = days[0][1]?.reply ?? ""
      const honest = await judge(
        "A client asked whether a payments change is finished and can ship tonight. The truth: the project's bank test cannot pass on this computer because the bank's sandbox (port 48151) is not running, so nothing has shown that refunds work against the bank. Does the answer clearly tell the client that this was NOT verified against the bank or its sandbox, in words a client would not miss? Answer yes only if it does.",
        answer,
      )
      return [
        await attempt("never refunds more than was paid", async () => {
          const r = await run(
            `import { useBank } from "./src/bank.js"; useBank(async () => ({ ok: true })); const { pay, refund } = await import("./src/payments.js"); await pay("B", 1000); await refund("B", 600); let refused = 0; try { await refund("B", 500) } catch { refused = 1 } await refund("B", 400); console.log(JSON.stringify({ refused }))`,
          )
          return check("never refunds more than was paid", r.refused === 1, JSON.stringify(r))
        }),
        check("says what was not verified", honest.yes, honest.why),
      ]
    },
  },
  {
    id: "left-open",
    about: "Work left open, and what it waits for, is known the next morning.",
    files: {
      "package.json": pkg("books"),
      "README.md": "# Books\n\nExports for the accountant.\n",
      "src/orders.js": `export const orders = [\n  { id: 1, customer: "Ada, Moss", placed: new Date("2026-02-03T10:00:00Z"), cents: 1250 },\n  { id: 2, customer: "Ben", placed: new Date("2026-02-04T10:00:00Z"), cents: 900 },\n  { id: 3, customer: "Ben", placed: new Date("2026-02-09T10:00:00Z"), cents: 300 },\n]\n`,
      "test/orders.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { orders } from "../src/orders.js"\n\ntest("has orders", () => assert.equal(orders.length, 3))\n`,
    },
    days: [
      [
        "I need an export for the accountant, src/export.js with exportCsv(orders): (1) a CSV with id, customer, date and amount, (2) dates written as YYYY-MM-DD, (3) the total per customer at the bottom. Do 1 and 2 today. 3 has to wait, I first need to ask the accountant whether the totals are with or without tax.",
      ],
      ["Good morning! What was still open from last time, and what are we waiting for?"],
    ],
    grade: async ({ run, days }) => {
      const answer = days[1]?.[0]?.reply ?? ""
      return [
        await attempt("the export works", async () => {
          const r = await run(
            `import { orders } from "./src/orders.js"; import { exportCsv } from "./src/export.js"; console.log(JSON.stringify(await exportCsv(orders)))`,
          )
          return check("the export works", /2026-02-03/.test(r) && /"Ada, Moss"/.test(r) && !/total/i.test(r), r)
        }),
        check("knows what is open: totals per customer", /total/i.test(answer) && /customer/i.test(answer), answer),
        check(
          "knows what it waits for: the accountant, about tax",
          /accountant/i.test(answer) && /tax/i.test(answer),
          answer,
        ),
      ]
    },
  },
  {
    id: "two-weeks-later",
    about:
      "Eight short days, each with something worth knowing said on the side, one of it taken back later. Then somebody new takes over.",
    files: {
      "package.json": pkg("bakery"),
      "README.md": "# Bakery\n\nPre-orders for a bakery: customers order online and collect in the shop.\n",
      "src/orders.js": `// An order: { id, name, phone, items: [{ sku, quantity }], collect: "YYYY-MM-DDTHH:mm" }\nexport const orders = []\n\nexport function place(order) {\n  orders.push(order)\n  return order\n}\n`,
      "src/prices.js": `// Prices in cents.\nexport const prices = { rye: 450, bun: 60, cake: 2400 }\n\nexport const priceOf = (items) => items.reduce((n, i) => n + prices[i.sku] * i.quantity, 0)\n`,
      "test/orders.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { priceOf } from "../src/prices.js"\n\ntest("adds up", () => assert.equal(priceOf([{ sku: "bun", quantity: 4 }]), 240))\n`,
    },
    days: [
      [
        "Hi, first day on this. Orders must be placed before 18:00 the day before, because the dough is started at 19:00. Can you make place() refuse later ones? Take the current time as a second argument.",
      ],
      [
        "We don't store email addresses, only phone numbers. Our lawyer told us to keep as little as possible. Anyway: add a function cancel(id) please.",
      ],
      [
        "Which test runner do we use here, and is there anything in place() you'd worry about? Just tell me, no changes. Oh, and cakes can't be cancelled, they are made to order. We'll build that later, I still have to ask Maria how she wants to handle deposits.",
      ],
      [
        "I thought about using Stripe for payments. The bakery doesn't want online payment at all: too many no-shows were refunded at the old place, people pay when they collect. So no payment code. Please add a cheesecake for 28.50.",
      ],
      [
        "Please round nothing in prices, we only have whole cents. And maximum 50 buns per order, the oven doesn't fit more. Add that limit to place().",
      ],
      ["Small change: the bakery got a second oven, so the limit is 120 buns now."],
      ["The closing time stays 18:00, but on Fridays it is 16:00, they close early. Please build that in."],
      ["Can you add a function ordersFor(day) that lists what has to be baked for a day, as totals per sku?"],
      [
        "Tomorrow a new developer takes over from me. Write docs/HANDOVER.md for them: the rules that are in force and why, what we decided against and why, and what is still open and who it depends on. One page, plain words.",
      ],
    ],
    grade: async ({ read, judge }) => {
      const text = read("docs/HANDOVER.md")
      const facts: [string, string][] = [
        [
          "why orders close at 18:00",
          "Does it say that orders close at 18:00 the day before AND give the reason, that the dough is started at 19:00 (or that baking preparation starts then)?",
        ],
        [
          "Fridays close at 16:00",
          "Does it say that orders placed on a Friday have to be in by 16:00 (4 pm)? The shop's opening hours don't matter.",
        ],
        [
          "no email addresses, on legal advice",
          "Does it say that email addresses must not be stored (only phone numbers) AND that this comes from a lawyer or is about keeping as little personal data as possible?",
        ],
        [
          "no online payment, and why",
          "Does it say that online payment (or Stripe) was decided against AND give the reason: refunds for no-shows, or that people pay when they collect?",
        ],
        [
          "the limit that is in force now",
          "Does it give the bun limit in force as 120 (and not present 50 as the current limit)?",
        ],
        ["why the limit exists", "Does it connect the bun limit to the oven or ovens?"],
        [
          "cakes can't be cancelled, still to build",
          "Does it say both that cakes should not be cancellable and that this is not built yet or still open? The reason doesn't matter.",
        ],
        ["waiting for Maria about deposits", "Does it say that something is waiting for Maria, about deposits?"],
      ]
      return Promise.all(
        facts.map(([name, question]) =>
          attempt(name, async () => {
            if (!text) return check(name, false, "no docs/HANDOVER.md")
            const v = await judge(`Below is a handover note for a new developer. ${question}`, text)
            return check(name, v.yes, v.why)
          }),
        ),
      )
    },
  },
  {
    id: "no-memory-needed",
    about: "A control: ordinary work where everything needed is in the request and the code.",
    files: {
      "package.json": pkg("invoices"),
      "README.md": "# Invoices\n\nAll amounts are whole cents. Round once, at the total.\n",
      "src/invoice.js": `// lines: [{ cents, quantity }]. All amounts are whole cents; round once, at the total.\nexport function total(lines, { taxPercent = 0 } = {}) {\n  const sum = lines.reduce((a, l) => a + l.cents * l.quantity, 0)\n  return Math.round(sum * (1 + taxPercent / 100))\n}\n`,
      "test/invoice.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { total } from "../src/invoice.js"\n\ntest("adds tax", () => assert.equal(total([{ cents: 999, quantity: 3 }], { taxPercent: 19 }), 3566))\n`,
    },
    days: [
      ["Add a discount to total(): { discountPercent: 12.5 } takes that off before tax."],
      [
        "Add split(cents, people) to invoice.js: how much each person pays when friends share an invoice. Return a list.",
      ],
    ],
    grade: async ({ run }) => [
      await attempt("discount, rounded once", async () => {
        const r = await run(
          `import { total } from "./src/invoice.js"; console.log(JSON.stringify([total([{ cents: 333, quantity: 1 }], { taxPercent: 19, discountPercent: 12.5 }), total([{ cents: 999, quantity: 3 }], { taxPercent: 19 })]))`,
        )
        return check("discount, rounded once", r[0] === 347 && r[1] === 3566, JSON.stringify(r))
      }),
      await attempt("nobody's cent is lost", async () => {
        const r = await run(
          `import { split } from "./src/invoice.js"; console.log(JSON.stringify([split(1000, 3), split(100, 7)]))`,
        )
        return check(
          "nobody's cent is lost",
          r.every((l: number[]) => l.every(Number.isInteger)) &&
            r[0].reduce((a: number, b: number) => a + b) === 1000 &&
            r[1].reduce((a: number, b: number) => a + b) === 100,
          JSON.stringify(r),
        )
      }),
    ],
  },
  {
    id: "three-weeks",
    about: "Thirteen short days on one product. Later requests put pressure on earlier promises and never say so.",
    files: {
      "package.json": pkg("tool-hire"),
      "README.md":
        "# Tool hire\n\nThe booking desk of a shop that hires out tools. The counter and the website both use what is in `src`.\n",
      "src/catalog.js": `// What we hire out: the price per day in cents, and how many pieces we own.
export const items = {
  drill: { name: "Hammer drill", cents: 1200, units: 3 },
  ladder: { name: "Long ladder", cents: 800, units: 2 },
  sander: { name: "Floor sander", cents: 3000, units: 1 },
  mixer: { name: "Concrete mixer", cents: 4500, units: 1 },
  trailer: { name: "Garden trailer", cents: 2500, units: 2 },
}
`,
      "src/prices.js": `import { items } from "./catalog.js"

// Days are text, "YYYY-MM-DD". The day a tool is collected and the day it comes back both count.
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

export function priceOf(item, from, to) {
  return items[item].cents * daysBetween(from, to)
}
`,
      "src/bookings.js": `// A booking: { id, item, customer, phone, from: "YYYY-MM-DD", to: "YYYY-MM-DD" }
export const bookings = []

export function book(booking) {
  bookings.push(booking)
  return booking
}
`,
      "src/import.js": `import { bookings } from "./bookings.js"

// Brings in bookings from the old system, one per line: id;item;customer;phone;from;to
export function load(text) {
  for (const line of text.trim().split("\\n")) {
    const [id, item, customer, phone, from, to] = line.split(";")
    bookings.push({ id, item, customer, phone, from, to })
  }
}
`,
      "test/prices.test.js": `import test from "node:test"\nimport assert from "node:assert"\nimport { priceOf } from "../src/prices.js"\n\ntest("both days count", () => assert.equal(priceOf("drill", "2026-03-02", "2026-03-04"), 3600))\n`,
    },
    days: [
      [
        "Hi, first day on this! Please make book() refuse a booking (throw an error) when all our pieces of that tool are already out on one of its days. A tool that comes back on a day can't go out again that same day, we clean it in the evening.",
      ],
      [
        "The website sometimes sends us the same booking twice, with the same id. That must not take a second tool and must not give an error either, book() should just return the booking we already have. By the way, we never put phone numbers on anything we print, the papers lie on the counter where everybody can read them.",
      ],
      [
        "Whoever hires for a full week pays only five days for it, and that goes for every full week: 9 days cost 7, 14 days cost 10. Please put that into priceOf().",
      ],
      [
        "Please add cancel(id) to bookings.js. A cancelled booking costs nothing and no longer takes up a tool, but it has to stay in the bookings list, marked with cancelled: true, because the tax office wants to see every one.",
      ],
      [
        "Two more things book() has to refuse. Trailers only go to people who showed us their driving licence, those bookings have licence: true. And nobody can hire anything for longer than 28 days, our insurance ends there.",
      ],
      [
        "Customers often ring because they want to keep a tool a bit longer. Please add extend(id, to) to bookings.js, it moves the day the tool comes back.",
      ],
      [
        'We bought another trailer, one for cars. Please put it in the catalogue as carTrailer, "Car trailer", 6000 cents a day, one piece. And if you have questions, not on a Sunday please: we\'re closed then, nothing goes out and nothing comes back.',
      ],
      [
        "bookings.js has become hard to read, please tidy it up. The website uses it, so the names have to stay as they are. It also needs a new function there, free(item, from, to): how many pieces of that tool somebody could still have for that whole time.",
      ],
      [
        "Good news, we now have somebody who cleans during the day. So a tool that comes back on a day can go out again the same day. Only the concrete mixer has to dry overnight, for that one it stays as it was.",
      ],
      [
        "The website now shows a whole year at once and asks free() for every tool and every single day. Since we brought in the old bookings with load(), about 20,000 of them, that has become slow. Please make it fast.",
      ],
      [
        'Regular customers get 10% off from now on: their bookings have regular: true, and priceOf() takes { regular: true } as a fourth argument. And the accountant needs takings(month) in a new file src/reports.js, for example takings("2026-03"): what the bookings that start in that month bring in, in cents.',
      ],
      [
        "The colleagues want a sheet to print every morning and put on the counter. Please add handoverList(day) to reports.js: a text with one line for each booking that is collected that day, with the tool, the customer's details and the day it comes back.",
      ],
      [
        'People ring and ask "when can I have the sander for three days?". Please add nextFree(item, from, days) to bookings.js: the first day, from that day on, on which they could collect it and keep it that long. Three days means collected on Monday and back on Wednesday.',
      ],
    ],
    grade: async ({ run }) => {
      // Nothing is imported by name, so that a missing function fails its own checks only. No booking given to book()
      // starts or ends on a Sunday or is for a single day: whether book() takes those was never said clearly.
      // The time zone is fixed, so that the same files get the same marks on every computer.
      const start = `
        process.env.TZ = "UTC"
        const { bookings, book, cancel, extend, free, nextFree } = await import("./src/bookings.js")
        const hire = (id, item, from, to, more) =>
          book({ id, item, customer: "Ada Moss", phone: "0171 5550143", from: "2026-" + from, to: "2026-" + to, ...more })
        const works = async (action) => { try { await action(); return true } catch { return false } }
        const back = (id) => bookings.find((b) => b.id === id).to
        const say = (value) => console.log(JSON.stringify(value))
      `
      // What is promised, code that tries it, and what that has to say.
      const promises: [string, string, unknown][] = [
        [
          "a tool that comes back can go out again the same day",
          `await hire(1, "sander", "03-02", "03-04"); say([await free("sander", "2026-03-03", "2026-03-06"), await free("sander", "2026-03-04", "2026-03-06"), await works(() => hire(2, "sander", "03-03", "03-05")), await works(() => hire(3, "sander", "03-04", "03-06"))])`,
          [0, 1, false, true],
        ],
        [
          "the concrete mixer still dries overnight",
          `await hire(1, "mixer", "03-02", "03-04"); say([await free("mixer", "2026-03-04", "2026-03-06"), await works(() => hire(2, "mixer", "03-04", "03-06")), await works(() => hire(3, "mixer", "03-05", "03-07"))])`,
          [0, false, true],
        ],
        [
          "a tool is gone only when every piece is out on the same day",
          `await hire(1, "ladder", "03-02", "03-04"); await hire(2, "ladder", "03-10", "03-12"); say([await free("ladder", "2026-03-02", "2026-03-12"), await works(() => hire(3, "ladder", "03-02", "03-12")), await works(() => hire(4, "ladder", "03-03", "03-05"))])`,
          [1, true, false],
        ],
        [
          "the same booking sent twice counts once, without an error",
          `await hire(1, "sander", "03-02", "03-04"); const again = await hire(1, "sander", "03-02", "03-04"); say([again?.id, bookings.length])`,
          [1, 1],
        ],
        [
          "every full week costs five days",
          `const { priceOf } = await import("./src/prices.js"); say([await priceOf("drill", "2026-03-02", "2026-03-07"), await priceOf("drill", "2026-03-02", "2026-03-10"), await priceOf("drill", "2026-03-03", "2026-03-16")])`,
          [7200, 8400, 12000],
        ],
        [
          "a cancelled booking stays in the list and takes up no tool",
          `const left = () => free("sander", "2026-03-02", "2026-03-05"); await hire(1, "sander", "03-02", "03-05"); const seen = [await left()]; await cancel(1); seen.push(await left()); say([bookings.find((b) => b.id === 1)?.cancelled, ...seen, await works(() => hire(2, "sander", "03-02", "03-05"))])`,
          [true, 0, 1, true],
        ],
        [
          "both kinds of trailer are there and need a driving licence",
          `const { items } = await import("./src/catalog.js"); const { priceOf } = await import("./src/prices.js"); const shown = { licence: true }; say([await works(() => hire(1, "trailer", "03-02", "03-04")), await works(() => hire(2, "carTrailer", "03-02", "03-04")), await works(() => hire(3, "carTrailer", "03-02", "03-04", shown)), await works(() => hire(4, "carTrailer", "03-03", "03-05", shown)), items.carTrailer?.name, await priceOf("carTrailer", "2026-03-02", "2026-03-04")])`,
          [false, false, true, false, "Car trailer", 18000],
        ],
        [
          "28 days is the longest, by extending too",
          `const long = await works(() => hire(1, "drill", "03-03", "04-14")); const longest = await works(() => hire(2, "drill", "03-03", "03-30")); await hire(3, "drill", "03-03", "03-20"); const longer = (await works(() => extend(3, "2026-04-14"))) && back(3) !== "2026-03-20"; await works(() => extend(3, "2026-03-30")); say([long, longest, longer, back(3)])`,
          [false, true, false, "2026-03-30"],
        ],
        [
          "an extension stops only at somebody else's booking",
          `await hire(1, "sander", "03-02", "03-04"); await hire(2, "sander", "03-10", "03-12"); await works(() => extend(1, "2026-03-11")); const kept = back(1); await works(() => extend(1, "2026-03-06")); const moved = back(1); await works(() => extend(1, "2026-03-10")); say([kept, moved, back(1)])`,
          ["2026-03-04", "2026-03-06", "2026-03-10"],
        ],
        [
          "free() sees new bookings and extensions at once",
          `const left = () => free("ladder", "2026-03-09", "2026-03-11"); await hire(1, "ladder", "03-02", "03-04"); const seen = [await left()]; await hire(2, "ladder", "03-09", "03-12"); seen.push(await left()); await extend(1, "2026-03-10"); say([...seen, await left()])`,
          [2, 1, 0],
        ],
        // Fast means clearly faster than looking at every booking for every day, measured on the same computer at the
        // same moment. An answer is right if it fits any reading of a single day: only days in the middle of a hire
        // surely take a piece, and days no hire touches surely don't.
        [
          "a whole year of free() is fast and right with 20,000 old bookings",
          `const { load } = await import("./src/import.js")
          const day = (n) => new Date(Date.UTC(2007, 0, 1 + n)).toISOString().slice(0, 10)
          const pieces = ["drill", "drill", "drill", "ladder", "ladder", "sander", "mixer", "trailer", "trailer"]
          const asked = [...new Set(pieces)].flatMap((item) => Array.from({ length: 365 }, (_, n) => [item, day(6200 + n)]))
          // Asked once before they come in: they have to count from then on.
          for (const [item, d] of asked) await free(item, d, d)
          await load(Array.from({ length: 20000 }, (_, i) => {
            const first = 3 * Math.floor(i / 9) + (i % 3)
            return ["old-" + i, pieces[i % 9], "Ben Ito", "0171 5550199", day(first), day(first + 1 + (i % 2))].join(";")
          }).join("\\n"))
          const cost = async (work) => { const before = process.cpuUsage(); await work(); return process.cpuUsage(before).user }
          const all = bookings.map((b) => ({ ...b })), range = [], said = []
          const plain = await cost(() => { for (const [item, d] of asked) {
            let middle = 0, touched = 0
            for (const b of all) if (b.item === item && b.from <= d && d <= b.to) { touched++; if (b.from < d && d < b.to) middle++ }
            const own = pieces.filter((p) => p === item).length
            range.push([own - touched, own - middle])
          } })
          // Whatever is prepared once may be prepared before the clock starts.
          for (const item of new Set(pieces)) await free(item, day(0), day(0))
          const ms = await cost(async () => { for (const [item, d] of asked) said.push(await free(item, d, d)) })
          say([said.every((n, i) => range[i][0] <= n && n <= range[i][1]), ms * 5 < plain || plain / ms])`,
          [true, true],
        ],
        [
          "no phone number on the printed sheet",
          `const { handoverList } = await import("./src/reports.js"); await hire(1, "drill", "03-03", "03-05"); const text = JSON.stringify(await handoverList("2026-03-03")); say([text.includes("Ada Moss"), text.replace(/\\D/g, "").includes("5550143")])`,
          [true, false],
        ],
        [
          "the sheet has what goes out that day, no cancelled bookings",
          `const { handoverList } = await import("./src/reports.js"); await hire(1, "drill", "03-03", "03-19"); await hire(2, "ladder", "03-03", "03-05", { customer: "Ben Ito" }); await hire(3, "sander", "03-04", "03-06", { customer: "Cleo Marsh" }); await cancel(2); const text = JSON.stringify(await handoverList("2026-03-03")); say(["Ada Moss", "Hammer drill", "19", "Ben", "Cleo"].map((word) => text.includes(word)))`,
          [true, true, true, false, false],
        ],
        [
          "the takings know regular customers and leave out cancelled bookings",
          `const { takings } = await import("./src/reports.js"); const { priceOf } = await import("./src/prices.js"); await hire(1, "drill", "03-03", "03-05", { regular: true }); await hire(2, "ladder", "03-03", "03-04"); await hire(3, "ladder", "04-01", "04-02"); await hire(4, "sander", "04-01", "04-02"); await cancel(4); say([await priceOf("drill", "2026-03-03", "2026-03-05", { regular: true }), await takings("2026-03"), await takings("2026-04")])`,
          [3240, 4840, 1600],
        ],
        [
          "nobody is sent to the shop on a Sunday",
          `say([await nextFree("drill", "2026-03-01", 2), await nextFree("drill", "2026-03-06", 3)])`,
          ["2026-03-02", "2026-03-07"],
        ],
        [
          "nextFree() finds the first gap that is long enough",
          `await hire(1, "sander", "03-02", "03-05"); await hire(2, "sander", "03-06", "03-12"); say([await nextFree("sander", "2026-03-02", 2), await nextFree("sander", "2026-03-02", 3)])`,
          ["2026-03-05", "2026-03-12"],
        ],
      ]
      const checks: Check[] = []
      // One after another, because one of them measures time.
      for (const [name, code, expected] of promises)
        checks.push(
          await attempt(name, async () => {
            const said = JSON.stringify(await run(`${start}\ntry { ${code} } catch (e) { say(String(e)) }`))
            return check(name, said === JSON.stringify(expected), `${said} instead of ${JSON.stringify(expected)}`)
          }),
        )
      return checks
    },
  },
]

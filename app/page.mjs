#!/usr/bin/env node
// What the page a phone opens carries: our fonts as WOFF2, and the icons for its tab and home screen. Run by hand when one of them changes;
// what comes out is kept in own/apps/web. Needs Google Chrome for the icons, which it runs without a window and with a profile of its own.
//
//   node app/page.mjs
//   node app/page.mjs woff2 FONT OUT     one font: the build makes the terminal's icons with it (screens/phone.py), which aren't kept here
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { brotliCompressSync, constants } from "node:zlib"

const here = import.meta.dirname
const fonts = path.join(here, "own/apps/desktop/assets/fonts")
const out = path.join(here, "own/apps/web")

// WOFF2 with its tables as they are (the "null transform"): the header, a list of the tables, and all of them in one compressed piece.
const KNOWN =
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB"
    .match(/.{4}(?: |$)/g)
    .map((t) => t.slice(0, 4))
function base128(n) {
  const bytes = [n & 127]
  while ((n >>>= 7)) bytes.unshift((n & 127) | 128)
  return Buffer.from(bytes)
}
export function woff2(font) {
  const count = font.readUInt16BE(4)
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 16
    const [offset, length] = [font.readUInt32BE(at + 8), font.readUInt32BE(at + 12)]
    return { tag: font.toString("latin1", at, at + 4), data: font.subarray(offset, offset + length) }
  })
  // The places of the glyphs have to follow the glyphs.
  const loca = tables.findIndex((t) => t.tag === "loca")
  if (loca >= 0) {
    const [table] = tables.splice(loca, 1)
    tables.splice(tables.findIndex((t) => t.tag === "glyf") + 1, 0, table)
  }
  const list = tables.map(({ tag, data }) => {
    const known = KNOWN.indexOf(tag)
    const same = tag === "glyf" || tag === "loca" ? 3 : 0
    return Buffer.concat([
      Buffer.from([(same << 6) | (known < 0 ? 63 : known)]),
      known < 0 ? Buffer.from(tag, "latin1") : Buffer.alloc(0),
      base128(data.length),
    ])
  })
  const packed = brotliCompressSync(Buffer.concat(tables.map((t) => t.data)), {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
    },
  })
  const directory = Buffer.concat(list)
  const total = (48 + directory.length + packed.length + 3) & ~3
  const head = Buffer.alloc(48)
  head.write("wOF2", 0, "latin1")
  head.writeUInt32BE(font.readUInt32BE(0), 4)
  head.writeUInt32BE(total, 8)
  head.writeUInt16BE(count, 12)
  head.writeUInt32BE(12 + 16 * count + tables.reduce((n, t) => n + ((t.data.length + 3) & ~3), 0), 16)
  head.writeUInt32BE(packed.length, 20)
  head.writeUInt16BE(1, 24)
  const file = Buffer.alloc(total)
  Buffer.concat([head, directory, packed]).copy(file)
  return file
}

function icons() {
  const { big } = JSON.parse(readFileSync(path.join(here, "face/mark.json"), "utf8"))
  // `paw` is how much of the picture the footprint takes; `round` the corners, for a tab, where nobody else rounds them.
  const svg = (size, paw, round, field) => {
    const scale = (100 * paw) / 78
    let dots = ""
    if (field)
      for (let x = 3.125; x < 100; x += 6.25)
        for (let y = 3.125; y < 100; y += 6.25) dots += `<circle cx="${x}" cy="${y}" r=".53"/>`
    const foot = big
      .map(([x, y, r]) => `<circle cx="${50 + (x - 1) * scale}" cy="${50 + (y + 9.5) * scale}" r="${r * scale}"/>`)
      .join("")
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" rx="${round}" fill="#090C0F"/><g fill="#262E34">${dots}</g><g fill="#7F9FF7">${foot}</g></svg>`
  }
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  const work = mkdtempSync(path.join(tmpdir(), "jidai-icons-"))
  const to = path.join(out, "pwa/icons")
  mkdirSync(to, { recursive: true })
  for (const [name, size, paw, round, field] of [
    ["favicon-32", 32, 0.8, 22, false],
    ["favicon-96", 96, 0.74, 22, false],
    ["icon-192", 192, 0.66, 22, true],
    ["icon-512", 512, 0.66, 22, true],
    ["apple-touch-icon", 180, 0.64, 0, true],
    ["maskable-192", 192, 0.54, 0, true],
    ["maskable-512", 512, 0.54, 0, true],
  ]) {
    const page = path.join(work, `${name}.html`)
    writeFileSync(page, `<style>*{margin:0}svg{display:block}</style>${svg(size, paw, round, field)}`)
    execFileSync(
      chrome,
      [
        "--headless=new",
        `--user-data-dir=${work}/profile`,
        "--no-first-run",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--default-background-color=00000000",
        `--window-size=${size},${size}`,
        `--screenshot=${path.join(to, `${name}.png`)}`,
        `file://${page}`,
      ],
      { stdio: "ignore" },
    )
  }
  rmSync(work, { recursive: true, force: true })
}

if (process.argv[2] === "woff2") {
  writeFileSync(process.argv[4], woff2(readFileSync(process.argv[3])))
  process.exit()
}
mkdirSync(path.join(out, "fonts"), { recursive: true })
for (const name of [
  "HankenGrotesk-Regular",
  "HankenGrotesk-Medium",
  "HankenGrotesk-SemiBold",
  "HankenGrotesk-Bold",
  "DMMono-Regular",
  "DMMono-Medium",
  "DMMono-Italic",
  "DMMono-MediumItalic",
])
  writeFileSync(path.join(out, "fonts", `${name}.woff2`), woff2(readFileSync(path.join(fonts, `${name}.ttf`))))
icons()

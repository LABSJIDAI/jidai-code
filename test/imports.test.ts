import assert from "node:assert/strict"
import { test } from "node:test"
import { scan } from "../src/atlas/scan.ts"
import { repo } from "./helpers.ts"

/** Each language: a tiny project, and the connections a person reading it would draw. */
const CASES: Record<string, { files: Record<string, string>; expect: Record<string, string[]> }> = {
  "TypeScript: relative, index, .js to .ts, path aliases, dynamic and re-exports": {
    files: {
      "tsconfig.json": `{ // comments are allowed\n "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["src/lib/*"], }, } }`,
      "src/a.ts": `import { b } from "./b.js"\nimport type { T } from "@lib/types"\nexport * from "./dir"\n// import "./no"\nconst x = await import("./lazy")`,
      "src/b.ts": "export const b = 1",
      "src/lib/types.ts": "export type T = 1",
      "src/dir/index.ts": "export {}",
      "src/lazy.tsx": "export {}",
      "src/no.ts": "",
    },
    expect: { "src/a.ts": ["src/b.ts", "src/dir/index.ts", "src/lazy.tsx", "src/lib/types.ts"] },
  },
  "TypeScript: packages of one workspace, through exports and unbuilt output": {
    files: {
      "package.json": "{}",
      "packages/core/package.json": `{ "name": "@x/core", "exports": { ".": "./dist/index.js", "./util/*": { "import": "./src/util/*.ts" } } }`,
      "packages/core/src/index.ts": "",
      "packages/core/src/util/deep.ts": "",
      "apps/web/package.json": `{ "name": "web" }`,
      "apps/web/main.ts": `import "@x/core"\nimport "@x/core/util/deep"\nimport "react"`,
    },
    expect: { "apps/web/main.ts": ["packages/core/src/index.ts", "packages/core/src/util/deep.ts"] },
  },
  "Python: absolute, relative, names that are modules, and the standard library": {
    files: {
      "app/__init__.py": "",
      "app/main.py": `import io, os\nfrom app.models import User, Order\nfrom . import views\nfrom .services.mail import (\n  send,\n)\n"""\nimport app.fake\n"""`,
      "app/io.py": "",
      "app/models/__init__.py": "",
      "app/models/User.py": "",
      "app/views.py": "",
      "app/services/__init__.py": "",
      "app/services/mail.py": "",
      "app/fake.py": "",
    },
    expect: { "app/main.py": ["app/models/User.py", "app/models/__init__.py", "app/services/mail.py", "app/views.py"] },
  },
  "Go: packages are folders, tests belong to theirs": {
    files: {
      "go.mod": "module example.com/shop\n",
      "cmd/main.go": `package main\nimport (\n "fmt"\n cart "example.com/shop/internal/cart"\n)`,
      "internal/cart/cart.go": "package cart",
      "internal/cart/cart_test.go": "package cart",
    },
    expect: { "cmd/main.go": ["internal/cart/"], "internal/cart/cart_test.go": ["internal/cart/"] },
  },
  "Rust: modules, nested use, other crates": {
    files: {
      "Cargo.toml": `[workspace]\nmembers = ["core", "cli"]`,
      "core/Cargo.toml": `[package]\nname = "my-core"`,
      "core/src/lib.rs": "mod store;\npub mod net { }",
      "core/src/store/mod.rs": "mod disk;\nuse super::config::Config;",
      "core/src/store/disk.rs": "use crate::{config::{Config, Mode}, store};",
      "core/src/config.rs": "",
      "cli/Cargo.toml": `[package]\nname = "cli"`,
      "cli/src/main.rs": "use my_core::config::Config;\nfn main() { my_core::run() }",
    },
    expect: {
      "core/src/lib.rs": ["core/src/store/mod.rs"],
      "core/src/store/mod.rs": ["core/src/config.rs", "core/src/store/disk.rs"],
      "core/src/store/disk.rs": ["core/src/config.rs", "core/src/store/mod.rs"],
      "cli/src/main.rs": ["core/src/config.rs", "core/src/lib.rs"],
    },
  },
  "Java and Kotlin by package": {
    files: {
      "src/main/java/com/a/App.java":
        "package com.a;\nimport com.b.Store;\nimport static com.b.Util.max;\nimport java.util.List;",
      "src/main/java/com/b/Store.java": "package com.b;",
      "src/main/java/com/b/Util.java": "package com.b;",
      "src/main/java/com/c/View.kt": "package com.c\nimport com.b.*",
    },
    expect: {
      "src/main/java/com/a/App.java": ["src/main/java/com/b/Store.java", "src/main/java/com/b/Util.java"],
      "src/main/java/com/c/View.kt": ["src/main/java/com/b/"],
    },
  },
  "C#, C++, Swift": {
    files: {
      "Web/Home.cs": "using System;\nusing Shop.Data;\nnamespace Shop.Web { }",
      "Data/Db.cs": "namespace Shop.Data;",
      "native/src/main.cpp": `#include <vector>\n#include "util/log.h"`,
      "native/include/util/log.h": "",
      "Package.swift": "",
      "Sources/App/main.swift": "import Foundation\nimport Kit",
      "Sources/Kit/Kit.swift": "",
    },
    expect: {
      "Web/Home.cs": ["Data/Db.cs"],
      "native/src/main.cpp": ["native/include/util/log.h"],
      "Sources/App/main.swift": ["Sources/Kit/"],
    },
  },
  "Ruby, PHP, Dart, Elixir, Lua, Zig, shell, Protobuf, Terraform": {
    files: {
      "lib/shop/cart.rb": `require_relative "item"\nrequire "json"`,
      "lib/shop/item.rb": "",
      "composer.json": `{ "autoload": { "psr-4": { "App\\\\": "app/" } } }`,
      "app/Home.php": "<?php\nnamespace App;\nuse App\\Models\\{User, Post as P};",
      "app/Models/User.php": "<?php",
      "app/Models/Post.php": "<?php",
      "pubspec.yaml": "name: shop",
      "lib/main.dart": "import 'package:shop/api.dart';\nimport 'dart:io';",
      "lib/api.dart": "",
      "lib/web.ex": "defmodule Shop.Web do\n  alias Shop.{Cart, Repo}\nend",
      "lib/cart.ex": "defmodule Shop.Cart do\nend",
      "lib/repo.ex": "defmodule Shop.Repo do\nend",
      "init.lua": `local x = require("conf.keys")`,
      "conf/keys.lua": "",
      "m.zig": `const a = @import("std"); const b = @import("n.zig");`,
      "n.zig": "",
      "run.sh": "source ./env.sh",
      "env.sh": "",
      "api/v1/a.proto": `import "api/v1/b.proto";`,
      "api/v1/b.proto": "",
      "infra/main.tf": `module "x" { source = "./net" }`,
      "infra/net/vpc.tf": "",
    },
    expect: {
      "lib/shop/cart.rb": ["lib/shop/item.rb"],
      "app/Home.php": ["app/Models/Post.php", "app/Models/User.php"],
      "lib/main.dart": ["lib/api.dart"],
      "lib/web.ex": ["lib/cart.ex", "lib/repo.ex"],
      "init.lua": ["conf/keys.lua"],
      "m.zig": ["n.zig"],
      "run.sh": ["env.sh"],
      "api/v1/a.proto": ["api/v1/b.proto"],
      "infra/main.tf": ["infra/net/"],
    },
  },
}
for (const [name, c] of Object.entries(CASES))
  test(name, async (t) => {
    const s = await scan(repo(t, c.files), null)
    for (const [f, uses] of Object.entries(c.expect)) assert.deepEqual([...s.files.get(f)!.uses].sort(), uses, f)
  })

test("a script named like the standard library is not what a package imports", async (t) => {
  const s = await scan(
    repo(t, {
      "app/__init__.py": "",
      "app/main.py": "import logging\nimport types\nimport tools.build\nimport shared",
      "scripts/logging.py": "",
      "scripts/run.py": "import logging",
      "scripts/types.py": "",
      "tools/build.py": "",
      "src/shared.py": "",
    }),
    null,
  )
  assert.deepEqual([...s.files.get("app/main.py")!.uses].sort(), ["src/shared.py", "tools/build.py"])
  assert.deepEqual(s.files.get("scripts/run.py")!.uses, ["scripts/logging.py"], "its neighbour, for a script")
})

test("manifests in shapes nobody expected cost their own connections at most", async (t) => {
  const s = await scan(
    repo(t, {
      "package.json": `{ "name": "root", "main": 7, "exports": [1, null] }`,
      "packages/a/package.json": `{ "name": "a", "source": ["src/index.ts"], "module": {} }`,
      "packages/a/src/index.ts": "",
      "packages/b/package.json": `{ "name": "b", "source": { "x": 1 }, "main": null }`,
      "packages/b/tsconfig.json": `{ "compilerOptions": { "baseUrl": null, "paths": { "@/*": [null, "./src/*"], "~/*": "./src/*", "x": 3 } } }`,
      "packages/b/src/c.ts": "",
      "packages/b/main.ts": `import "a"\nimport "root"\nimport "b"\nimport "@/c"\nimport "~/c"\nimport "x"`,
      "composer.json": `{ "autoload": { "psr-4": ["app/"] } }`,
      "tsconfig.json": `[]`,
      "Lib/Db.cs": "\uFEFFnamespace Shop.Data;",
      "Web/Home.cs": "\uFEFFusing Shop.Data;",
    }),
    null,
  )
  const uses = s.files.get("packages/b/main.ts")!.uses
  assert.ok(uses.includes("packages/a/src/index.ts") && uses.includes("packages/b/src/c.ts"), uses.join())
  assert.deepEqual(s.files.get("Web/Home.cs")!.uses, ["Lib/Db.cs"])
})

test("long comments and large namespaces don't hold everything up", async (t) => {
  const commented = `export default {\n${"  // some: 'commented out line',\n".repeat(4000)}}\n`
  const files: Record<string, string> = {
    "a.ts": commented,
    "b.ts": `export /* ${"line\n".repeat(400)} */ const x = 1\n`,
    "c.c": `/*${" * words and words\n".repeat(30_000)}*/\n#include "d.h"\n`,
    "d.h": "",
    "E.java": `/*${"\n".repeat(200_000)}*/\npackage x;\n`,
  }
  for (let i = 0; i < 1500; i++) files[`n/${i % 9}/F${i}.cs`] = `using N;\nusing N;\nnamespace N;\n`
  const dir = repo(t, files)
  const started = performance.now()
  const s = await scan(dir, null)
  const took = performance.now() - started
  assert.deepEqual(s.files.get("c.c")!.uses, ["d.h"])
  assert.ok(took < 3000, `${Math.round(took)} ms`)
})

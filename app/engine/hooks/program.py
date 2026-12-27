"""The program's own name, and what it is compiled with."""
from lib import edit


def run():
    build = "cli/script/build.ts"
    edit(
        build,
        ("`--user-agent=opencode/${Script.channel}/${Script.version}/cli`", "`--user-agent=jidai-code/${process.env.JIDAI_VERSION}`"),
        ("""      OPENCODE_CLI_NAME: "'opencode'",\n""", """      OPENCODE_CLI_NAME: "'jidai-engine'",\n      JIDAI_VERSION: JSON.stringify(process.env.JIDAI_VERSION),\n"""),
        ("outfile: path.join(outdir, name, \"bin\", binary),", 'outfile: path.join(outdir, name, "bin", "jidai-engine"),'),
        ('const executableName = item.os === "win32" ? `${binary}.exe` : binary', 'const executableName = item.os === "win32" ? "jidai-engine.exe" : "jidai-engine"'),
        # Packing the phone's page takes a minute. It is packed again when it has changed.
        ("await Bun.write(appArchive, await buildAppArchive(Script.channel, Script.version, { skipBuild: skipWebUi }))", 'if (process.env.JIDAI_PAGE_PACKED !== "1") await Bun.write(appArchive, await buildAppArchive(Script.channel, Script.version, { skipBuild: skipWebUi }))'),
        # What went into it, for the licences.
        ("    bytecode: true,\n", "    bytecode: true,\n    metafile: true,\n"),
        ("  verifySimulationGraph(simulationInputs)\n", """  verifySimulationGraph(simulationInputs)
  await Bun.write(path.join(outdir, "inputs.json"), JSON.stringify(Object.keys(result.metafile?.inputs ?? {})))
"""),
        # The library behind the relay reads its own package.json for its version, and the whole file would come with it.
        ("    build.onLoad({ filter: /[/\\\\]internal[/\\\\]httpApi", """    build.onLoad({ filter: /[/\\\\]@opentunnel[/\\\\]client[/\\\\]package\\.json$/ }, async (args) => {
      const { name, version } = await Bun.file(args.path).json()
      return { contents: JSON.stringify({ name, version }), loader: "json" }
    })
    build.onLoad({ filter: /[/\\\\]internal[/\\\\]httpApi"""),
        ("Scalar/Swagger UI assets are not bundled in OpenCode", "Scalar/Swagger UI assets are not bundled in jidai-code"),
    )
    # The interface for the terminal isn't in it, and so isn't what checks that interface.
    edit(
        "cli/script/verify-artifact.ts",
        ('    "/packages/simulation/src/frontend/simulation.ts",\n    "/packages/simulation/src/frontend/server.ts",\n', ""),
    )

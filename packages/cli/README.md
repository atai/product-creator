# Product Creator CLI: feature catalog and product specification as code

**Product Creator** keeps the logic of a product (features, business objects, workflows, requirements and acceptance criteria) as YAML next to the code. People and AI agents plan in the same catalog, and the product specification (PRD) is generated from it. Every feature is traceable to its code, tickets and tests.

`@atai-ecooz/product-creator` is the command line of Product Creator for CI pipelines and AI coding agents. It needs only Node.js, without Electron and without the desktop app.

- **GitHub:** [atai/product-creator](https://github.com/atai/product-creator) (source, desktop app releases, documentation, issues)
- **ecooz:** [Product Creator on ecooz.net](https://ecooz.net/support/docs/product-creator) (connect AI clients such as ChatGPT, Claude and Cursor to your Product Creator through the ecooz relay)

## Quick start

```sh
npx @atai-ecooz/product-creator init .          # connect a repository: writes product-creator.yml and the catalogs
npx @atai-ecooz/product-creator lint .          # validate the feature catalog
npx @atai-ecooz/product-creator spec --check .  # fail when the generated spec is out of date
```

Requires Node.js 22 or later.

## Commands

| Command | What it does |
| --- | --- |
| `init [folder]` | Connect a repository: writes `product-creator.yml` and the catalogs (`--dry-run` lists the files) |
| `lint [folder...]` | Validate the catalogs: broken references, unknown types, duplicates and design problems (`--warnings`, `--info`, `--json`, `--tracker`) |
| `spec [folder...]` | Generate the specification (`spec.md` for people, JSON for agents); captures screenshots when configured (`--no-screens` to skip); `spec --check` compares with the repository (`--fail-untranslated` fails on missing translations) |
| `migrate [folder...]` | Move `functions/` folders to `features/`, then report remaining catalog errors (non-zero exit if any remain) |
| `skill [--out <file>]` | Write the agent skill as `SKILL.md` for Claude Code, Cursor and other AI agents |

Every subcommand accepts `--help` / `-h`. The exit code is non-zero when there are errors, so every command works as a CI gate.

## In CI

Pin the version and check the catalog on every push, for example in GitHub Actions:

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 24
- run: npx @atai-ecooz/product-creator@0.11 lint .
- run: npx @atai-ecooz/product-creator@0.11 spec --check .
```

## For AI agents

`product-creator skill` writes a skill that teaches an AI coding agent how to plan through the catalog: changes to features, requirements and acceptance criteria are drafted, approved by a person and then implemented. The desktop app also runs an MCP server (Model Context Protocol), so agents can read and change the catalog through tools. An agent on another machine connects through the ecooz relay.

## Desktop app

The editor of the catalog, the approval of changes and the MCP server are in the desktop app for macOS, Windows and Linux: [releases on GitHub](https://github.com/atai/product-creator/releases/latest).

## Links

- Documentation: [user guide](https://github.com/atai/product-creator/tree/main/docs/source/user-guide)
- Remote access for AI agents: [ecooz.net](https://ecooz.net/support/docs/product-creator)
- Issues and source: [github.com/atai/product-creator](https://github.com/atai/product-creator)

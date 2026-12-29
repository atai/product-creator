# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.12.0] - 2026-12-29

### Changed
- PRODUCTCREATOR-76 Track token usage by model for planning and implementation (#39) ([d4a6315](https://github.com/atai/product-creator/commit/d4a63151be233b93de29dfb0238f2edc12644465))
- PRODUCTCREATOR-90 Stateless MCP Streamable HTTP server (#40) ([5140baf](https://github.com/atai/product-creator/commit/5140baf9f2cf5e98d31ddb4b351495a9b29cc070))
- PRODUCTCREATOR-94 Node 24 minimum (`engines.node` >= 24) (#41) ([3c8bb77](https://github.com/atai/product-creator/commit/3c8bb774ea29845d3557549c8beeeee6586f1ccc))

### Fixed
- PRODUCTCREATOR-93 Project-scoped entry lookups; Approve no longer fails with "business object not found" (#38) ([04cd78a](https://github.com/atai/product-creator/commit/04cd78a6767758ba0f0cd6ec296e82ace071233b))
- PRODUCTCREATOR-80 Table overflow containment across Spec, Desktop lists, and document export (#37) ([5c2072c](https://github.com/atai/product-creator/commit/5c2072c2e71ef1a29f48da24a92da9c0bc8c3bd4))


## [0.11.13] - 2026-12-27

### Fixed
- PRODUCTCREATOR-92 Change review: single Description, Specification/Properties tabs, real Focus collapse, Next unreviewed edge labels, and Question → YAML `open_questions` via apply-plan ([33077bc](https://github.com/atai/product-creator/commit/33077bcff8a4c94c5a7614defcb1fe57bad1d90b))

## [0.11.12] - 2026-12-27

### Changed
- PRODUCTCREATOR-77 Add token-economy rules to `product-creator://skill` and the `implement` brief ([af83509](https://github.com/atai/product-creator/commit/af835092c9a1afd49384d43d0a6093ae0b4995f1))

### Fixed
- PRODUCTCREATOR-77 Fix screens.test.ts CI flake: bind a free ephemeral port instead of a random high port (`EADDRINUSE`) ([cd32b69](https://github.com/atai/product-creator/commit/cd32b6945e73131ac81933d45db275ad48103fb7))

## [0.11.11] - 2026-12-26

### Changed
- PRODUCTCREATOR-91 Refresh the screens on catalog writes instead of reloading the window ([a5e3b64](https://github.com/atai/product-creator/commit/a5e3b64a86620f68d6c37a29f7916e80a99f6b36))
- PRODUCTCREATOR-89 Pass 1 UI redesign: Features, Changes, primitives, claim-by-claim ([1bd4938](https://github.com/atai/product-creator/commit/1bd49382cd5979dd12162959f91fe4703cd19d33))
- PRODUCTCREATOR-90 Plan the stateless MCP server (approved) ([5dabb22](https://github.com/atai/product-creator/commit/5dabb22485a479e51e682332d158c7c3bde1d8b7))
- PRODUCTCREATOR-77 Plan token-economy rules in the skill and the implement brief (draft) ([f6a87ed](https://github.com/atai/product-creator/commit/f6a87edfaeb3cb65acff511a1cc5cd8e5ae8377b))

## [0.11.10] - 2026-12-25

### Changed
- PRODUCTCREATOR-88 Clean the link-comparison log ([c5b3775](https://github.com/atai/product-creator/commit/c5b3775bcd699389222102b850ebaa1d624d36bb))
- PRODUCTCREATOR-83 Isolate the catalogs of projects ([0c6fc01](https://github.com/atai/product-creator/commit/0c6fc011ee0c6ea80b1e9acc8574667b55e56882))

## [0.11.9] - 2026-12-24

### Changed
- PRODUCTCREATOR-86 Warn when a change touches a feature without its ticket key ([e44ef03](https://github.com/atai/product-creator/commit/e44ef036432cabbccd2218560b6c0f4a5bcbe8d2))
- PRODUCTCREATOR-87 Brief proof size counts the handed-over bytes ([7cf17ed](https://github.com/atai/product-creator/commit/7cf17edab9cf5c6cce54b931d2213e58f6c876fd))
- PRODUCTCREATOR-85 Skill rule: requirements and criteria describe the current state ([b31546c](https://github.com/atai/product-creator/commit/b31546ca0741b2a1cba96528ad3e2c104db40e74))

## [0.11.8] - 2026-12-19

### Changed
- PRODUCTCREATOR-84 pin @sentry/cli back to 3.8.2 (GlitchTip rejects v4 chunk upload) ([0cbe97a](https://github.com/atai/product-creator/commit/0cbe97aa9fd34bcdf292c1034875cdbaa6ae8ef9))

## [0.11.7] - 2026-12-19

### Changed
- PRODUCTCREATOR-82 Scope filter: project and component ([1898242](https://github.com/atai/product-creator/commit/18982422a909cbf798b478cd54a8fdaaf1ae2199))
- move exact pins within their majors; @sentry/cli 4; pnpm 12.30.1 ([12fd7bd](https://github.com/atai/product-creator/commit/12fd7bd2445ba8c902ad29558e51f3ead9515778))
- eslint 9 -> 10, @eslint/js 10.0.1, globals 17, react-hooks 7 ([71a0783](https://github.com/atai/product-creator/commit/71a07831c7501a7790029d48d323ebf773b72787))
- vitest 4 -> 5; react/react-dom 19.1.0 -> 19.3.1 ([5c4a90d](https://github.com/atai/product-creator/commit/5c4a90db2176c337840480dbcb1c6124d6fb626e))
- mermaid 12 -> 13 ([50b5caa](https://github.com/atai/product-creator/commit/50b5caa18995c12ceb575d416ca26c2dc9c4f67a))
- react-markdown 9 -> 10 ([1f49a66](https://github.com/atai/product-creator/commit/1f49a6602393df5be7c1a69fe36b63649a85c79e))
- cytoscape-dagre 2 -> 4 (+ types 2.3.4) ([8e41066](https://github.com/atai/product-creator/commit/8e410663c7b3fb7a550f0cb5f1f17c3d9242e171))
- tinybase 6 -> 10 ([d48be76](https://github.com/atai/product-creator/commit/d48be7645810b2a9edf8e981e4d6266bc7d78b22))
- js-yaml 4 -> 5 ([c430e94](https://github.com/atai/product-creator/commit/c430e9447efa0ce2858f3e354b105e24c5873234))
- chokidar 4 -> 6 ([d9adadb](https://github.com/atai/product-creator/commit/d9adadb0d399aed9a5de046b7e0f4ef74650d508))
- @types/node 20 -> 22 (floor of engines node >=22) ([e018821](https://github.com/atai/product-creator/commit/e0188211f124228314d87be4c02db867e18cb1ea))
- PRODUCTCREATOR-81 Update dependencies within declared ranges ([7ce20a1](https://github.com/atai/product-creator/commit/7ce20a1f9ed5deaa8150148678674b75d7e54b2b))
- Bump tar from 7.5.23 to 7.5.24 ([c006eeb](https://github.com/atai/product-creator/commit/c006eeb3c7a9d2f6221df7c67e6b74ab40ad9746))
- Bump semver from 7.7.3 to 7.8.6 ([0316811](https://github.com/atai/product-creator/commit/031681163584af177563e17313a1dbb9d7f6a2fc))
- Bump cross-spawn from 7.0.6 to 7.1.2 ([5f4c9f7](https://github.com/atai/product-creator/commit/5f4c9f799abbb85ce97a4ce874086d622b4f008d))
- Bump flatted from 3.3.3 to 3.4.4 ([ec321db](https://github.com/atai/product-creator/commit/ec321db194f35d716ab8510000e4f85dffaf0703))

## [0.11.6] - 2026-12-18

### Changed
- PRODUCTCREATOR-80 Workspace: the services and libraries tables fit the page width ([8693a70](https://github.com/atai/product-creator/commit/8693a708f834df28751d62aa4128c157f107d983))
- PRODUCTCREATOR-79 CLI help/flags, migrate report, schema messages, npm screens, fail-untranslated ([ce4543b](https://github.com/atai/product-creator/commit/ce4543b9080f73ff9b60ec0a8ad796fbc81f6a8f))

## [0.11.5] - 2026-12-17

### Fixed
- PRODUCTCREATOR-79 CLI `--help`/`-h` for every subcommand and exit 2 on unknown flags; clearer `objects`/`open_questions` schema errors; `migrate` grouped compatibility report with non-zero exit on catalog errors; npm CLI screenshot capture enabled (`--no-screens` opt-out); optional `spec --check --fail-untranslated` ([ce4543b](https://github.com/atai/product-creator/commit/ce4543b9080f73ff9b60ec0a8ad796fbc81f6a8f))

## [0.11.4] - 2026-12-12

### Changed
- PRODUCTCREATOR-78 Goal page: what a goal is and how the product reaches it; links on the Goals page ([2c37153](https://github.com/atai/product-creator/commit/2c37153eb5a0d95496e64c25b0aff29027f988e4))

## [0.11.3] - 2026-12-10

### Changed
- PRODUCTCREATOR-75 Acceptance results of the screen criteria with screenshots ([be6e1c8](/Users/ra/git/product-creator/./commit/be6e1c8ce3981820dcdba02ff62c9846347596c1))
- PRODUCTCREATOR-75 Screen criteria of the diagrams are smoke checks; PRODUCTCREATOR-48 fixes of the streams list and the project form ([8cf4a5a](/Users/ra/git/product-creator/./commit/8cf4a5ac27a40e57f9abc46b094ef70bcbccc3f6))
- PRODUCTCREATOR-68 The npm page of the package describes Product Creator and links to GitHub and ecooz.net ([5994713](/Users/ra/git/product-creator/./commit/59947139b6f02e21d06c10f425f8f5d4d1ef82bc))

## [0.11.2] - 2026-12-10

### Changed
- PRODUCTCREATOR-68 The npm package is @atai-ecooz/product-creator and is published through Trusted Publishing ([069ea00](https://github.com/atai/product-creator/commit/069ea00f1ff8e415f8064e5bdf15f1d29a5944bc))

## [0.11.1] - 2026-12-10

### Changed
- PRODUCTCREATOR-68 The npm job creates the workspace its init dry run lists ([630ca2b](https://github.com/atai/product-creator/commit/630ca2b37f458b765103ac0f6df3ffd835051fe4))

## [0.11.0] - 2026-12-10

### Changed
- PRODUCTCREATOR-55 Acceptance results of criteria are recorded and shown (feature page, MCP, spec, check) ([782fcc3](https://github.com/atai/product-creator/commit/782fcc34d15a97229567f6cf7d4b34320941a6a5))
- PRODUCTCREATOR-74 The catalog watcher in its own file (catalogWatch.ts), so callers of the storage are no calls of the watcher ([dc0754f](https://github.com/atai/product-creator/commit/dc0754f058646c30aca5981546fb9bd3fb59ce0b))
- PRODUCTCREATOR-74 Catalog files are watched from the project root ([d45e221](https://github.com/atai/product-creator/commit/d45e221e1c90b8e6e1cc919e53060a5c02e2cb7e))
- PRODUCTCREATOR-68 The CLI is published to npm as @ecooz/product-creator ([332a12f](https://github.com/atai/product-creator/commit/332a12fee29a18e6275d6068f5d169d413959398))
- PRODUCTCREATOR-57 Texts that are not translated are listed (API, MCP list_translations, Problems page) ([4ee0a35](https://github.com/atai/product-creator/commit/4ee0a35ddec1721b2bec113d225572c9e92dc2c3))
- PRODUCTCREATOR-67 product-creator init connects a repository without the desktop app ([ff070d7](https://github.com/atai/product-creator/commit/ff070d72337e2454e135d82dfeb807e2ac77501a))

### Removed
- PRODUCTCREATOR-54 Events consumed but never emitted are reported for external systems too, also after a delete ([6c4da6e](https://github.com/atai/product-creator/commit/6c4da6ee30658553c48b3188c3e6186cf0246ca5))

## [0.10.0] - 2026-12-10

### Changed
- PRODUCTCREATOR-74 The catalog watcher in its own file (catalogWatch.ts), so callers of the storage are no calls of the watcher ([dc0754f](/Users/ra/git/product-creator/commit/dc0754f058646c30aca5981546fb9bd3fb59ce0b))
- PRODUCTCREATOR-74 Catalog files are watched from the project root ([d45e221](/Users/ra/git/product-creator/commit/d45e221e1c90b8e6e1cc919e53060a5c02e2cb7e))
- PRODUCTCREATOR-68 The CLI is published to npm as @ecooz/product-creator ([332a12f](/Users/ra/git/product-creator/commit/332a12fee29a18e6275d6068f5d169d413959398))
- PRODUCTCREATOR-57 Texts that are not translated are listed (API, MCP list_translations, Problems page) ([4ee0a35](/Users/ra/git/product-creator/commit/4ee0a35ddec1721b2bec113d225572c9e92dc2c3))
- PRODUCTCREATOR-67 product-creator init connects a repository without the desktop app ([ff070d7](/Users/ra/git/product-creator/commit/ff070d72337e2454e135d82dfeb807e2ac77501a))

### Removed
- PRODUCTCREATOR-54 Events consumed but never emitted are reported for external systems too, also after a delete ([6c4da6e](/Users/ra/git/product-creator/commit/6c4da6ee30658553c48b3188c3e6186cf0246ca5))

## [0.9.0] - 2026-12-09

### Changed
- PRODUCTCREATOR-40 Ticket keys are checked in the issue tracker ([79a8f55](https://github.com/atai/product-creator/commit/79a8f55f1b4089750a74188910f7e41063c1e219))
- PRODUCTCREATOR-41 References to spec items of other features ([4a43162](https://github.com/atai/product-creator/commit/4a43162b395ef15b31253f71f719864969cdc321))
- PRODUCTCREATOR-72 A test timeout of 30 s for the long-texts test of workComplete ([e1f2ab2](https://github.com/atai/product-creator/commit/e1f2ab24cf84f0b4a2ce67dd4f9a71aff626e516))

## [0.8.0] - 2026-12-09

### Changed
- PRODUCTCREATOR-64 Bytes of the PRODUCTCREATOR-64-bytes implementer run ([3a5e766](https://github.com/atai/product-creator/commit/3a5e766543734ada0068863bac27908f98cc6567))
- PRODUCTCREATOR-64 Token spent: bytes sent to the agent and received from it ([7e21e85](https://github.com/atai/product-creator/commit/7e21e85f68ac69dce229bec596d327070b4d6279))
- PRODUCTCREATOR-64 Token spent: share bars, sorting, bubbles; exact tokens of a change with one feature ([4cc3e14](https://github.com/atai/product-creator/commit/4cc3e143e5b742200848e93f4b106207fbc7503a))
- PRODUCTCREATOR-65 The comparison with the code follows HTTP calls built by a helper or with a query right after the path ([f3a95ff](https://github.com/atai/product-creator/commit/f3a95ff885a785bc0abcf5519001a2075a48a7d9))
- PRODUCTCREATOR-65 Feature matrix for agents and the matrix rule of the planner ([67ef9d6](https://github.com/atai/product-creator/commit/67ef9d6578ee31c86e720fa988568e905f6e6f0d))
- PRODUCTCREATOR-53 Approval gaps are visible at plan time ([ddedec6](https://github.com/atai/product-creator/commit/ddedec61ea1c637446961fe6a3c908c58fee07b2))
- PRODUCTCREATOR-69 Export documents as one HTML file and as one PDF per page size ([822e99c](https://github.com/atai/product-creator/commit/822e99cdb543aa1593c21251f4b24b0655bebafb))
- PRODUCTCREATOR-64 Token usage: records reported by agents, sums and the Token spent report ([89e1ecf](https://github.com/atai/product-creator/commit/89e1ecfed7ba4aebf69d6036c82aeee385a1643b))
- PRODUCTCREATOR-64 Goal G6 Token spending control; the skill card is split into serving, planner rules, hand-over and acceptance rules ([9cf1fc8](https://github.com/atai/product-creator/commit/9cf1fc866e370b806b2e44e28468caae99f2a6f4))

## [0.7.0] - 2026-12-09

### Changed
- PRODUCTCREATOR-71 Goals page and a goal filter for features and business objects ([8acf16a](https://github.com/atai/product-creator/commit/8acf16a8f80b7ea89f06c889a2d7b6e445035352))
- PRODUCTCREATOR-70 An agent opens and closes projects of the workspace with the owner's confirmation ([3a72e6c](https://github.com/atai/product-creator/commit/3a72e6c1fbc02541d9ac9ba03c4aa93c0e29d201))
- PRODUCTCREATOR-66 Links confirmed by the agent review of five features ([545c0f9](https://github.com/atai/product-creator/commit/545c0f9072d30c436d4308045a6ad2c4ae114248))
- PRODUCTCREATOR-66 This catalog in the automatic link check; owned code lies in the feature's component ([e2dae36](https://github.com/atai/product-creator/commit/e2dae366141152c1f3b402345961685e7b4142e1))
- PRODUCTCREATOR-66 Comparison with the code follows HTTP calls and factory handlers ([bb06040](https://github.com/atai/product-creator/commit/bb06040ffe8f5a036ff0f4d0276efa14d0e3de4a))
- PRODUCTCREATOR-66 Link review by an agent and the link check rules for agents ([17a4625](https://github.com/atai/product-creator/commit/17a4625a2180eb9e8808a4442406f804583c3bb4))
- PRODUCTCREATOR-66 Link check mode and the automatic comparison with the code ([f05e423](https://github.com/atai/product-creator/commit/f05e423beb6417cd07ee36f65ce9bff5bc5f4da0))
- PRODUCTCREATOR-66 Watcher tests wait for the file system events to start ([8a8c337](https://github.com/atai/product-creator/commit/8a8c337c8a8ee5f1d26a51490fb79fed201771bf))

## [0.6.2] - 2026-12-04

### Changed
-  PRODUCTCREATOR-19 Documents in the app: one menu entry, preview and PDF export ([946e3d1](https://github.com/atai/product-creator/commit/946e3d1f330e81cea9583dd56b9045c59d12693f))
- PRODUCTCREATOR-19 Print documents: links from detail diagrams to the text ([3b8cd71](https://github.com/atai/product-creator/commit/3b8cd71e8846e46ab4b8e96a422cd02372aab628))

## [0.6.1] - 2026-12-04

### Changed
- PRODUCTCREATOR-19 Short hand-over: the implementer builds and runs the automatic checks ([6734940](https://github.com/atai/product-creator/commit/6734940733cc6b49a9268de2f6988980962bf18e))
- PRODUCTCREATOR-19 Print text: tables, headings, signatures and watermark ([7f5cb8e](https://github.com/atai/product-creator/commit/7f5cb8e2371d2aa94bcb35c69bccae1a0e7fbb95))
- PRODUCTCREATOR-19 Plan print text fixes. ([3062c5e](https://github.com/atai/product-creator/commit/3062c5e2bb6df715a5bd90e17d8cc62828392d03))
- PRODUCTCREATOR-10 Product description in English for the current product: catalog, lifecycle, validation, spec and work packages, desktop app, MCP ([9c3c832](https://github.com/atai/product-creator/commit/9c3c832dd656160d293e07268f70abb2ace8b49d))

## [0.6.0] - 2026-12-01

### Changed
-  PRODUCTCREATOR-19 Approve draft entries on implement; roll back only the files of a failed write. ([73c8aa2](https://github.com/atai/product-creator/commit/73c8aa2fdad20510257e1306f79b26684451d990))
- PRODUCTCREATOR-19 Link catalog objects, approve print entries, plan approval on implement. ([e7c38df](https://github.com/atai/product-creator/commit/e7c38df1cf2f9ea25f22e04b9cea2e9383153393))
- PRODUCTCREATOR-19 Skill: size verdicts, complete brief check, planning and acceptance rules. ([f276449](https://github.com/atai/product-creator/commit/f27644902917d430d40a46a0aa4225808d628ac1))
- PRODUCTCREATOR-19 Go and no-go limits for work packages. ([10c4760](https://github.com/atai/product-creator/commit/10c4760042e1d1412e1bb3be7607af6afaf18587))
- Enhance change review functionality and UI updates ([d86a650](https://github.com/atai/product-creator/commit/d86a650378aebeeb98ff18369e0f21050176379e))
- PRODUCTCREATOR-19 Checkpoint: spec scopes and freshness check; print documents unfinished ([0475fc9](https://github.com/atai/product-creator/commit/0475fc985f4ca3bee995c9dfb4672973a200295e))

## [0.5.0] - 2026-11-30

### Changed
- PRODUCTCREATOR-52 Implement code linking and validation for features outside the code base ([3dd31ba](https://github.com/atai/product-creator/commit/3dd31ba07a1346ad8cf55a4d99180fb8103b519f))
- PRODUCTCREATOR-63 Planner and implementer roles: the implementer's brief from the work package ([112de0c](https://github.com/atai/product-creator/commit/112de0ca0e454f4c9751bd59c20d133530349566))
- PRODUCTCREATOR-50 Pages on the shared layout: Changes, change, Problems, Interfaces, diagram and Doc with help ([7b79903](https://github.com/atai/product-creator/commit/7b799039c7fc018ef22bc575a719c795a49b8e5d))
- PRODUCTCREATOR-62 Agent spec within budget: no translations in chunks, work package for changes, test and report ([3c208f0](https://github.com/atai/product-creator/commit/3c208f087d062747d14ccf752625bfd479218129))
- PRODUCTCREATOR-50 Navigation (breadcrumbs, back/forward) and saved screen state in the app profile ([0cbe5b9](https://github.com/atai/product-creator/commit/0cbe5b9635a48298fae29365d4692f91d226fc4b))
- PRODUCTCREATOR-61 Skill: verify while planning, packages without a change, implementing, docs; checks in get_project ([cf65dfc](https://github.com/atai/product-creator/commit/cf65dfcab1cbedbdd819ee862b6986623b32af25))
- PRODUCTCREATOR-61 Agent skill from the MCP server and the work package of a change ([a4eba97](https://github.com/atai/product-creator/commit/a4eba97bdf12e8bbd4a48408b654f3d9d9cf7a35))
- PRODUCTCREATOR-46 Goals as objects; features and streams link to the goals they serve ([0f48a1a](https://github.com/atai/product-creator/commit/0f48a1a0b91cdc2822c3c1f1e710e9ccebcea909))
- PRODUCTCREATOR-45 Refactoring: entry kind registry, save pipeline, merge patches and components through MCP ([90f6b09](https://github.com/atai/product-creator/commit/90f6b09941af70b530f743e86672405fd986332e))
- Implement resolveSaveTarget function to streamline app ID handling in save operations ([d711ce1](https://github.com/atai/product-creator/commit/d711ce14873ec3d9b9096880119c6b07cbef4e75))

## [0.4.0] - 2026-11-29

### Added
- Add i18n field to business objects and features ([418a457](https://github.com/atai/product-creator/commit/418a45745319b57fb42b3d92182f7b06bdfeab89))

### Changed
- PRODUCTCREATOR-59 Creation and change dates of catalog entries ([1b351f1](https://github.com/atai/product-creator/commit/1b351f1f48efe93532009cb38c14b76ff02c9648))
- PRODUCTCREATOR-44 Changes of existing entries: plan, check, implement, spec, MCP and UI; PRODUCTCREATOR-47 change lifecycle stream ([84a79ba](https://github.com/atai/product-creator/commit/84a79ba2b34e9c22646517cbd743c34725019ae3))
- PRODUCTCREATOR-51 Catalog diagram in modes (events and streams, data, calls, unlinked) and Mermaid diagrams in the spec ([611b8cc](https://github.com/atai/product-creator/commit/611b8cc17ac8e3c03d13010057fd8f1caaf2da51))
- PRODUCTCREATOR-26 Error stream implemented; spec regenerated. ([9025944](https://github.com/atai/product-creator/commit/9025944d1fe1c1032fcbe70cfb40484336743ecc))

## [0.3.1] - 2026-11-29

### Changed
- PRODUCTCREATOR-26 Keep app file paths (app:///) in scrubbed stacks so source maps apply when the app is installed in a home folder ([3447da3](https://github.com/atai/product-creator/commit/3447da33a548de466087ab1eda130c32801df33e))

## [0.3.0] - 2026-11-29

### Changed
- Enhance Sentry release check functionality ([29a68e5](https://github.com/atai/product-creator/commit/29a68e5ea2866ebdc6f4e72b8bf6a7e58b8d375a))
- PRODUCTCREATOR-43 … (события сервисов) и PRODUCTCREATOR-26 Error reporting to GlitchTip: @sentry/electron in main and renderer, scrubbing, source maps of releases, check-release. ([c6ca869](https://github.com/atai/product-creator/commit/c6ca8695030e9bf88e7eae7fb5edd9cce9261a3a))
- PRODUCTCREATOR-43 Runtime events of services: update_component in MCP, components table in the spec, Runtime events field; desktop emits app.error.raised ([d47dffa](https://github.com/atai/product-creator/commit/d47dffa4ec1ccd36cc42339e59ae8f48f447d019))

## [0.2.2] - 2026-11-28

### Added
- Add emits property to ComponentModel and validate runtime events for libraries ([097f732](https://github.com/atai/product-creator/commit/097f732a40ffeca34e05694bdff25ca8dd600ba0))

### Changed
- PRODUCTCREATOR-43 Streams as first-class entries: external systems, lifecycle, plans, checks, spec; error stream of 26 ([ed0fef7](https://github.com/atai/product-creator/commit/ed0fef738bd4116a32788056d930a187b5f8faf5))
- PRODUCTCREATOR-37 i18n: interface in en/ru/de, project languages, translations in forms (i18n blocks with staleness checks), spec per language ([7f14a87](https://github.com/atai/product-creator/commit/7f14a87749ec2db4ba4ff6bfd1b26ab48755295b))

## [0.2.1] - 2026-11-28

### Changed
- Refactor screenshot capture functionality and update documentation ([d4d8686](https://github.com/atai/product-creator/commit/d4d868604089ee4b70b955239d74732dde42b7d6))
- PRODUCTCREATOR-34 Clear all catalog warnings: acceptance with real verify tests, answered questions, requirements matched to code; fix verify filter syntax. ([8eff65c](https://github.com/atai/product-creator/commit/8eff65c5da3c056ccd136b1f01ece525b23ae07d))
- PRODUCTCREATOR-34 Design checks (advisory by default, strict and per-check overrides), info level, streams validated, Prisma enums, plan move; catalog fixes from dogfooding. ([5edbbfe](https://github.com/atai/product-creator/commit/5edbbfe586f0510091e59ad79826fbd1b6a465a9))

## [0.2.0] - 2026-11-28

### Added
- Add product vision, goals, actors, glossary, and tracker to product-creator.yml ([91bf27e](https://github.com/atai/product-creator/commit/91bf27e4a0464e9474ee8f60e7add29687667adc))
- Add catalog lint command and update CI workflow for product catalog validation ([b35d175](https://github.com/atai/product-creator/commit/b35d1750f26a14d64ea75b362a97c0a35f5a3741))

### Changed
- Update spec documentation to clarify screenshot capture behavior ([755114f](https://github.com/atai/product-creator/commit/755114f6a3b9c8ca8cb17504aa7899e1c47a268b))
- Implement screenshot capture functionality and enhance spec generation ([0bb4c50](https://github.com/atai/product-creator/commit/0bb4c5078fa95d01b900cd13991e0803eda7432d))
- Enhance graph layout and edge label handling ([f0cf523](https://github.com/atai/product-creator/commit/f0cf5239e5511b09b30257d001b747b28d0cd544))
- Update dependencies and enhance graph visualization features ([774aa56](https://github.com/atai/product-creator/commit/774aa5674d0d9dfdbc0e2dc1e3a8119ff8101417))
- Implement spec generation and documentation features ([17817f3](https://github.com/atai/product-creator/commit/17817f32d1d52a518dee1c98bf73ddb94369b946))
- Enhance data model and MCP documentation with product context and API updates ([1250f66](https://github.com/atai/product-creator/commit/1250f66f7ae7b88203d3e9c6c773844d928e5d99))
- Enhance feature and workflow management with tickets and code references ([7162c0f](https://github.com/atai/product-creator/commit/7162c0fd177bc9baeb72e9057da79beba398b1e0))
- Enhance FeatureForm and validation with spec fields support ([24337f2](https://github.com/atai/product-creator/commit/24337f26eca246d25d3ce5b3a2540d97ab243cf2))

### Removed
- PRODUCTCREATOR-32 Feature spec fields, lifecycle draft/approved/implemented/deprecated/removed, keep unknown card fields on read. ([ddfec25](https://github.com/atai/product-creator/commit/ddfec25ea5cc323eabc15df9d9186bdca0fd9b38))
- Remove deprecated sync mapping and feature YAML files for args, settings, updater, userData, and hooks from the desktop product documentation. ([04671de](https://github.com/atai/product-creator/commit/04671def80aea67c7b097845aafeec44ca23f7fd))

## [0.1.5] - 2026-11-27

### Removed
- Refactor project structure and dependencies: removed deprecated 'apps/pc' directory and updated related configurations ([16057c0](https://github.com/atai/product-creator/commit/16057c0d2228ef2d34081a78214b77074cd20623))

## [0.1.4] - 2026-11-27

### Added
- Update package.json and pnpm-lock.yaml to enhance version management scripts and add semver dependency ([08caf86](https://github.com/atai/product-creator/commit/08caf864cc98ba68d67d663dc7297fe8663749f7))
- Update package.json and source files to enhance copyright information and add repository links ([d2d50aa](https://github.com/atai/product-creator/commit/d2d50aaa2552bc437f11c3620ff8af5aefeb6df4))

### Changed
- PRODUCTCREATOR-16 Fix Windows dist build: quote the copyright argument for cmd.exe (it contains spaces) ([39ba4cf](https://github.com/atai/product-creator/commit/39ba4cf891da633fa3e8a703f39b503d8f9c8bb7))
- PRODUCTCREATOR-28 PRODUCTCREATOR-29 PRODUCTCREATOR-30 User and dev docs: features, migrate, validation, lint, plan-check MCP tools, code sync statuses ([9be264d](https://github.com/atai/product-creator/commit/9be264d2d0731b485ba3a04fa311877f1c678b6e))
- PRODUCTCREATOR-19 Rewrite document templates design to the decisions: YAML source of truth, Function→Feature, no new feature entity, generator later ([c41e597](https://github.com/atai/product-creator/commit/c41e59753b79dd3b873fbef7ff8d2f30ca9b8fca))
- Implement live window management and enhance OpenApiGenerationManager with cancelAll method ([caded90](https://github.com/atai/product-creator/commit/caded9084892cb8e3613cda550b66f6af0829b6b))
- PRODUCTCREATOR-29 UI and CLI: Problems page, impact on feature and object pages, business objects and Check in the feature form, product-creator lint ([12184e4](https://github.com/atai/product-creator/commit/12184e402fd0148dccae7ebda1bb81a2b395bb1c))
- PRODUCTCREATOR-29 MCP plan checks: validate_catalog, validate_plan, impact_of_change, find_duplicates, get_object; write tools return the model issues they were rejected for ([0e32e45](https://github.com/atai/product-creator/commit/0e32e453c91b89bc0bbd488f8df43fadd827948d))
- PRODUCTCREATOR-29 Model validation in core: references, field types, duplicates, schemas; Feature.objects; plan checks, impact, save guard; fix catalog file watcher (chokidar 4 has no globs) ([a1b6f6d](https://github.com/atai/product-creator/commit/a1b6f6d1206c2392ae1b6ec08684c1776b73f5b6))
- PRODUCTCREATOR-28 Migrate this repo's catalog: docs/product/desktop/functions/ -> features/ (12 cards, product-creator migrate) ([f6cf5ba](https://github.com/atai/product-creator/commit/f6cf5ba017d30a69317d30241e1a3d3384f3129f))
- PRODUCTCREATOR-28 Rename Function to Feature: features/ folder (functions/ still read), feature schema, API/MCP aliases, UI routes, migrate command ([917270d](https://github.com/atai/product-creator/commit/917270deb4f9573550486805a72ab968d4e575f0))

### Removed
- PRODUCTCREATOR-30 Code sync links code functions to features: linked/proposed/candidate/stale, link sets source_file and calls, create only on request, unlink instead of lifecycle removed ([8d592be](https://github.com/atai/product-creator/commit/8d592be23927c8a83d242f4c1b391fc6b92ce863))


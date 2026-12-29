Core package (@pc/core)
=======================

TypeScript sources bundled by electron-vite in the desktop main process. Modules are imported by path:
``@pc/core/storage``, ``@pc/core/project/model`` ...

Storage
-------

``getStorage()`` returns a singleton ``FunctionStorage`` (the class name is historical; TinyBase tables:
features, workflows, streams, business_objects, projects, apps, events, edges). Feature methods:
``getAllFeatures``, ``getFeatureById``, ``saveFeature``, ``getFeaturesOfApp``; the old
``getAll``/``getById``/``save`` remain as deprecated aliases. ``modelSnapshot()`` feeds validation;
``configureStorage({ watch: false })`` disables the watcher (CLI). The catalog rows are keyed by the
project of their catalog file and the entry id (``BaseRepository``, row key ``<projectId>|<id>``,
PRODUCTCREATOR-83), so equal ids of different projects never shadow each other; the getters by id take
the project (or fall back to an id that only one project defines). Entry HTTP routes accept ``app`` as
a component id or a project id (PRODUCTCREATOR-93); list responses include ``project`` and ``component``
on each row so the UI can pass that scope on Approve and other mutations.

* **Manifest mode** (desktop): ``configureStorage({ manifest: toStorageEntities(projects) })`` — projects
  and components come from the project models; project/app CRUD over HTTP returns an error (the
  desktop editor uses ``project/model`` directly via IPC).
* **Config mode** (legacy ``configRoot``): ``configureStorage({ configRoot })`` — projects/apps are YAML
  files in ``<configRoot>/projects`` and ``<configRoot>/apps`` (default ``<cwd>/config``). Kept for
  callers that do not pass a manifest.
* ``resetStorage()`` closes watchers; the desktop calls it when the workspace changes.

Every app (service) has a ``directory`` with the catalog; ``features/`` (and the legacy ``functions/``),
``workflows/``, ``streams/``, ``business-objects/`` are loaded and watched. chokidar 4 has no globs, so
in manifest (desktop) mode the watcher watches the **root of every open project**, not the component folders,
so a component folder that is removed and comes back (git checkout, a move away and back) or is created later is
read again. An ``ignored`` function keeps only ``product-creator.yml``, the folders below the catalog root, the
component files (``*.pc.yml``) and the YAML files of the catalog folders; ``node_modules``, ``.git``, build
output and other files under the root are never read and the walk does not enter them. A change of
``product-creator.yml`` or of a component file calls ``StorageOptions.onProjectFilesChanged``; the desktop
``Workspace`` then re-reads the projects (one reload after a burst of events) and reconfigures the storage.
``whenWatching()`` resolves when it is ready. On macOS the file system events can start up to about a second
later when the machine is busy, and a file changed in that window gives no event; the watcher tests wait a
second after ``whenWatching()``.

Entry kinds, the save pipeline and the page table
--------------------------------------------------

One place per concept (PRODUCTCREATOR-45):

* ``src/catalog/kinds.ts`` — the registry of entry kinds (``ENTRY_KINDS``, ``KIND_INFO``): id field, store
  table, list of the catalog model, whether names must be unique, the UI-only fields that are never written;
  ``idOf``, ``normalizeKind``, ``writable`` and ``assertNever``. Storage (``getEntry``, ``saveEntry``, the
  repositories of every kind), validation (``entriesOf``, duplicates), plans, changes, the MCP kind enums and the
  renderer read it. A new kind is added there; the exhaustive records and ``switch`` statements make the
  compiler point at every place that must handle it.
* ``src/catalog/save.ts`` — ``asSaved(kind, previous, data)``: the entry as it will be written (UI-only fields
  dropped, translations stamped, dates set). Every save, ``applyPlan`` (checks and the save guard) and the
  proposals of changes use it, so a check sees exactly what a save writes. All save routes go through
  ``createSaveHandler`` (``src/http/handlers.ts``): target component, model check, save, 201 for a new entry.
* Product context lists (``CONTEXT_LISTS`` in ``project/model.ts``): goals, actors, systems and glossary are
  read, checked (id rule, uniqueness, extra rules) and updated through one descriptor each.
* Lists of one scope (a component, or a project for all its components — ``app.scope.choose``):
  ``storage.entriesOf(kind, scope)`` builds on ``storage.appsOfScope(scope)``. Every list route (``index``,
  ``business-objects``, ``workflows``, ``streams``, ``graph``, ``changes``, ``validation``, ``interfaces``,
  ``matrix``, ``diagram``) uses them; a scope the store does not know yet
  has no entries (it never falls back to the whole catalog).
* Partial updates: ``src/utils/merge-patch.ts`` is RFC 7386. ``update_catalog_entry`` applies it to the
  stored card. ``mergeProjectPatch(current, patch)`` turns a patch with ``upsert`` / ``remove`` of list items
  and a partial ``i18n`` into the full patch ``updateProject`` writes. The core write paths keep replace
  semantics, because the forms send whole values.
* Renderer: ``src/renderer/src/routes.tsx`` is the table of pages; the router, the main and Presentation menus
  and the app-aware paths of the header read it.
* MCP: the input of ``update_project`` must cover every field of ``ProjectPatch`` except the app-only ones
  (``slug``, ``docs``, ``catalogRoot``); the compiler checks it (``satisfies``).

Project model
-------------

YAML-as-database persistence of projects, services and libraries (see
:doc:`/user-guide/projects-and-services` for the file format).

``project/model.ts``

* ``openProject(root)`` — read the v2 files; on the first open import from the layout and write them;
  migrate a v1 ``product-creator.yml``. Returns ``{ project, origin: 'read' | 'imported' | 'migrated', notes }``.
  Refuses the home directory and the filesystem root.
* ``readProject(root)`` — read only (``null`` if there is no v2 file). Component files are searched
  below ``catalogRoot``; the folder of a component file is its catalog.
* Editor operations, each validating and writing YAML immediately: ``updateProject(root, patch)``,
  ``saveComponent(root, input)`` (create when ``id`` is missing; slug must be unique; kind change renames
  the file), ``deleteComponent(root, id)`` (removes the file and ``dependsOn`` references; catalog is
  kept), ``importNewComponents(root)`` (discovered folders whose ``path`` is not in the model).
* ``toStorageEntities(projects)`` — projects and apps for the storage; app id = component UUID,
  libraries get a ``(lib)`` suffix in the app name.
* Writes are atomic (temp file + rename).

``project/discovery.ts`` — ``discoverComponents(root)`` (pnpm / npm workspaces, kind heuristics,
Prisma schema, OpenAPI candidates filtered by ``git ls-files``, ``workspace:`` dependencies),
``slugify()``.

``interfaces/generator.ts`` — OpenAPI generation (PRODUCTCREATOR-23):

* ``runOpenApiGenerate(project, component, { onLog, env, signal })`` — spawns ``openapi.generate.command``
  with ``shell: true`` in ``cwd`` (default: component path; must be inside the project root), as a detached
  process group so that timeout / cancel kill the whole tree (``taskkill /T`` on Windows). stdout/stderr
  are streamed to ``onLog`` and kept (last 200 kB). The result state is ``ok`` / ``failed`` / ``timeout`` /
  ``cancelled``; exit code 0 additionally requires that all listed spec files exist and parse
  (``operations`` = number of operations found).
* ``OpenApiGenerationManager`` — status per component id, no parallel runs of one component,
  ``generate`` / ``generateAll`` (sequential) / ``cancel``, ``info(project)`` (spec file status: exists,
  mtime, operations) and an event stream (``status`` / ``log``) for the UI.
* ``buildEnv`` adds ``node_modules/.bin`` of the cwd chain and common tool dirs to PATH and sets ``CI=1``;
  ``loginShellPath()`` resolves the PATH of the user's login shell (the desktop app does this on start).
* Config helpers in ``project/model.ts``: ``normalizeGenerate`` (single line command, timeout 1–3600,
  ``cwd`` inside the project), ``assertInsideRoot``. Detection in ``project/discovery.ts``:
  ``detectOpenApiGenerator``.

The desktop main process exposes the editor operations over IPC (``pc:editor:*`` in
``apps/desktop/src/shared/ipc.ts``); after every successful write the workspace is re-read and the
workspace-changed event is sent. The renderer refreshes the subscribed screens in place
(``renderer/src/catalogRefresh.ts``, app.ui.refresh); the window reloads only when the set of open
projects or their components changes. Generation uses ``pc:openapi:info|generate|generate-all|cancel`` and
pushes ``pc:openapi:event`` (log chunks and status changes) to the renderer.

Issue tracker check
-------------------

``tracker/`` (PRODUCTCREATOR-40) checks the ticket keys of the catalog in the issue tracker of a project, on demand only
(``POST /api/tracker/check``, ``lint --tracker``, the Problems page, the MCP tool ``check_tickets``). Nothing else reaches the network.

* ``config.ts``: the supported kinds (``TRACKER_KINDS``, ``youtrack``), the codes (``unknown_ticket``, ``ticket_resolved``,
  ``tracker_unavailable``) and ``trackerProblem``, which refuses an unknown kind and any key that would hold a secret (``token``, ``password``, ...)
  before ``updateProject`` normalises the settings. ``TrackerConfig`` (``project/model.ts``) has ``issueUrl``, ``kind``, ``url``, ``project``,
  ``vault`` (``address``, ``path``, ``field``) and ``token_env``; it never has a token.
* ``types.ts`` and ``provider.ts``: a provider answers, for a list of keys, which exist and which are resolved, names its ``batchSize`` and
  looks nothing else up; ``providerFor(kind)`` is the registry (an unknown kind names the supported ones). A failure is a ``TrackerError``
  whose ``reason`` is told to the user and never holds the token.
* ``youtrack.ts``: ``GET <url>/api/issues?query=issue ID: <keys>&fields=idReadable,resolved`` with ``Authorization: Bearer <token>``, 50 keys
  per request, 10 s timeout; 401 and 403 are ``token refused``, a network error or timeout ``tracker unreachable``, another status
  ``tracker answered with status <code>``.
* ``token.ts``: ``resolveToken`` tries Vault (``VAULT_TOKEN`` from the environment, ``GET <address>/v1/<path>``, KV 1 and 2), the token file
  and the environment variable ``token_env`` in this order; ``saveToken`` writes the token file with mode 0600.
* ``dataDir.ts``: the app data folder. The desktop main process calls ``setTrackerDataDir(userData)`` at start; the command line uses
  ``PC_USER_DATA_DIR`` or the folder of the app. Files: ``tracker/<project id>.token`` and ``tracker/<project id>.cache.json``.
* ``check.ts``: ``checkTickets(project, model, options)`` collects the keys of the entries and changes of the project, asks only the keys that are not
  in the cache (kept for an hour, keys and their state only), splits them into batches and builds the issues; any failure gives the one issue
  ``tracker_unavailable`` and no ticket issue, and is not cached. ``checkConnection`` backs Check connection. Options inject the fetch,
  the clock, the environment, the data folder and the providers (the tests use a fake provider and local fake YouTrack and Vault servers;
  no test reaches a real tracker).

Routes: ``GET /api/tracker?project=`` (settings, kinds, the source of the token), ``POST /api/tracker/check``, ``POST /api/tracker/connection``,
``POST`` / ``DELETE /api/tracker/token`` (the token file). No answer holds a token. The settings are saved with ``updateProject`` (IPC
``pc:editor:updateProject``); **Settings → Issue tracker** is ``TrackerSettings.tsx``, the **Check tickets** button is on ``pages/problems.tsx``.
The smoke check ``node apps/desktop/scripts/smoke-screens.mjs tracker`` drives both against a fake YouTrack server.

HTTP handlers
-------------

``http/routes/**/route.ts`` export ``GET``/``POST``/``PUT``/``DELETE`` handlers
``(request: Request, { params }) => Response``. ``http/router.ts`` contains the route table and
``dispatch(request)``. Main endpoints:

.. list-table::
   :header-rows: 1

   * - Endpoint
     - Description
   * - ``GET /api/workspace``
     - mode (web/desktop), projects, apps
   * - ``GET /api/tracker`` / ``POST /api/tracker/check|connection|token``
     - tracker settings and token source; check of the ticket keys; Check connection; the token file
   * - ``GET /api/index?app=`` / ``GET /api/card?id=`` / ``POST /api/save``
       (aliases ``/api/features``, ``/api/feature``, ``/api/save-feature``)
     - features
   * - ``GET /api/business-objects?app=&hierarchical=`` / ``POST /api/save-business-object``
     - business objects
   * - ``GET /api/workflows`` / ``/api/workflow?id=`` / ``POST /api/save-workflow``
     - workflows
   * - ``GET /api/streams`` / ``/api/stream?id=`` / ``POST /api/save-stream``
     - streams
   * - ``GET /api/graph``
     - event graph; an id that several open projects define gets one node per project (PRODUCTCREATOR-83)
   * - ``GET /api/diagram?mode=events|data|calls&bounded_context=&app=&lifecycle=&focus=&expand=``
     - diagram modes (``src/diagram/build.ts``): nodes, edges, unlinked entries; the spec uses the same
       builder for its Mermaid diagrams (``src/spec/mermaid.ts``). An id that several open projects define is
       drawn once per project: the node id carries it (``feature:<projectId>|<id>``), the label names the
       project, references resolve within the entry's own project (PRODUCTCREATOR-83)
   * - ``POST /api/validate``
     - JSON Schema validation of a feature
   * - ``GET /api/validation?app=`` / ``POST /api/validate-plan``
     - model validation of the catalog / of proposed changes (``change``: into that change; with ``change``
       it also warns ``change_ticket_key`` for a touched feature whose tickets lack the key of the change)
   * - ``POST /api/apply-plan``
     - write a plan atomically, or into a change with ``change`` (``src/change/write.ts``; the same ticket key warning)
   * - ``GET /api/work-package?project=&change=|feature=``
     - the work of a change or a feature (``src/spec/work.ts``): ``handOver`` builds the package whole, checks it
       and measures it against the limits of the project (``src/spec/limits.ts``); with no-go the answer is 409
       with the target and the report only. Every way to get the work (this route, MCP ``get_work_package``, the
       prompt ``implement``, the change file of the agent bundle) goes through ``handOver``
   * - ``GET /api/changes?app=`` / ``GET /api/change?id=``
     - planned changes (``src/change``): list / one change with current and proposed versions and issues
   * - ``POST /api/acceptance`` / ``GET /api/acceptance?feature=``
     - acceptance results of criteria (``src/acceptance/store.ts``, PRODUCTCREATOR-55): ``recordAcceptance`` checks a
       result (feature, criterion, way run|manual|external, outcome pass|fail, version, evidence: an http(s) link or an
       existing file inside the project) and names the refused field; it appends the result to
       ``<catalog folder of the component>/acceptance/<feature id>.yml`` (the folder above ``features/``; written
       atomically; the feature file is never touched) with ``criterionFingerprint`` of the criterion (given, when, then,
       text, verify). ``criterionState`` gives accepted (latest result passed, fingerprint equal), failed, outdated
       (fingerprint differs) or not_accepted; ``listAcceptance`` returns them with the latest result and the history
       (and the ``version`` of the project: ``package.json`` of its root). ``acceptanceIndex`` reads the files for the
       spec (``SpecFeature.acceptance``, the marks and count of ``human.ts``, ``acceptance`` of the agent chunk; present
       only when a result exists) and ``criteria_not_accepted`` of ``validation/design.ts`` (info, implemented features).
       The loader of the catalog does not read ``acceptance/``. The feature page shows it in
       ``AcceptanceResults.tsx``; MCP ``get_acceptance`` / ``record_acceptance``
   * - ``POST /api/usage`` / ``GET /api/usage?change=``
     - token usage (``src/usage/store.ts``, PRODUCTCREATOR-64): ``parseUsage`` checks a record against its change and
       names the refused field; ``saveUsage`` keeps it in ``<catalog root>/usage/<change id>.yml`` (ordered by
       ``recorded`` and ``run``; the same run replaces its record; written atomically, no other file is touched);
       ``usageTotals`` sums by change (``usage: null`` is no data), ticket, role, model and feature (``exact``: records
       naming only the feature, or none in a change whose only feature entry it is; ``shared``: the other records of a
       change with the feature); a sum also has ``sent_bytes`` and ``received_bytes``, ``null`` when no record carries
       them, never 0. MCP ``record_usage`` / ``get_usage`` and the Token spent mode of the Graph page
       (``UsageReport.tsx``: table with share bars and sorting on every column, or bubbles with areas in proportion
       to the totals; ``view``, ``sort`` and ``dir`` are address parameters kept in the saved view of ``/graph``)
       use these routes only
   * - ``GET /api/matrix[?context=&app=]``
     - the feature matrix and its summary (``src/catalog/matrix.ts``, ``buildMatrix``): bounded context → entity →
       action → features, no empty cells; features of live changes (draft, approved) that are not in the catalog are
       ``planned: new``, those a live change deletes ``planned: removed``, with ``change``. The summary has the
       features per action and the entities that are in several contexts. When several projects define the same
       feature id, the rows carry ``project``/``projectName`` and a scope keeps only its own project's rows
       (PRODUCTCREATOR-83). The Matrix page and MCP ``get_feature_matrix`` use this route only
   * - ``GET /api/translations?project=&language=[&state=&limit=&offset=]``
     - the texts of a language that are not translated (``src/i18n/list.ts``, ``listTranslations``): ``missing``
       (no translation) and ``stale`` (the primary text changed), of features, business objects, workflows, streams,
       live changes and the product context, with the field path ``i18n.<language>.<path>`` and the primary text;
       paged, with the totals of both states. ``missing`` equals ``untranslated`` of the spec of the language (the
       versions a change proposes are not counted again). The primary language and a language the project does
       not have give 400 with ``languages``. The Problems page and MCP ``list_translations`` use this route only
   * - ``POST /api/change-lifecycle`` / ``POST /api/implement-change``
     - approve, back to draft or drop a change / write an approved change into its entries; the lifecycle an
       entry gets is one pure rule (``src/change/resulting.ts``, no Node modules, also used by the page of a
       change): ``draft`` becomes ``approved``, anything else stays. ``implementChange`` writes it and the
       change keeps what was written; the check of a change (``changeIssues``) asks ``plannedModel`` for
       ``implemented: true`` (approved changes as they will be written, drafts as proposed); work packages,
       sizes, documents and ``validate_plan`` / ``apply_plan`` use the planned values.
       ``writeEntries`` (``implement_change`` and a direct ``apply_plan``) runs its writes under a
       ``WriteJournal`` (``src/repository/journal.ts``): the file adapter notes every file just before it writes or
       removes it (the bytes it had, and the bytes it is about to leave) and every folder it creates. Only the
       calls of this write are noted (an ``AsyncLocalStorage``), so a save of a person in the app meanwhile is
       not. After a failure ``FunctionStorage.rollBack()`` puts a file back (its old bytes, or removes it when
       it was new) only while it still holds exactly what the write left or what it had before; any other content
       is a change of someone else or a partly written file, and is neither overwritten nor deleted. Such a file,
       and a file that could not be put back, is named with the reason in ``notPutBack`` and the answer does not
       say "rolled back". Folders the write created are removed when empty (``rmdir``, never with a file in them).
       The store is then read again from every file of the write, whatever it holds now (a file that cannot be
       parsed is not in the store). The file is compared first: nothing is staged or created for a file that
       needs nothing or must be left alone (also not a folder a person removed); only then are the old bytes
       staged in a temporary file, the file is read once more, and it is renamed, but a person can still write
       between that read and the rename. A file that a person made read-only is left and named. To keep the
       files whole, ``saveYamlFile`` writes a temporary file (``<file>.<id>.tmp``, ignored by the watcher) and
       renames it over the file, for every kind of file it saves; a file that cannot be written is refused as
       before (a rename alone would get around the permission)
   * - ``GET /api/impact?kind=&id=`` / ``GET /api/duplicates?kind=&name=&id=``
     - impact of a change / similar entries
   * - ``GET /api/spec-refs?feature=<id>``
     - the references of the spec items of a feature to items of other features, resolved (feature, name, item, ``exists``), and the items of other features that refer to them (``validation/specRefs.ts``; 400 without ``feature``)
   * - ``GET /api/links/review?kind=&id=&project=``
     - the links, code paths, questions and reasons of a feature or business object for the MCP prompt ``check_links`` (read only; 404 unknown id, 400 unknown kind)
   * - ``GET|POST /api/projects``, ``/api/projects/[id]``, ``GET|POST /api/apps``, ``/api/apps/[id]``
     - projects/apps (config mode only for writes)
   * - ``POST /api/apps/[id]/sync-code/{start,actions,execute}``, ``GET …/status/[syncId]``
     - code sync
   * - ``POST /api/apps/[id]/sync-schema/{start,actions,execute}``, ``GET …/status/[syncId]``
     - Prisma schema sync
   * - ``GET /api/interfaces?app=``
     - OpenAPI operations of services

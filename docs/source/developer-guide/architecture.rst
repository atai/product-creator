Architecture
============

Goal: an up-to-date specification (ТЗ) with a provable, end-to-end trace
**feature → code / schema / interface**, where a *feature* (formerly *function card*) is a
business capability in the YAML catalog.

.. mermaid::

   flowchart LR
     subgraph Desktop["apps/desktop (Electron)"]
       R["Renderer<br/>React pages"] -- "fetch('/api/*')<br/>→ window.pc.api (IPC)" --> P[Preload bridge]
       P --> M["Main process<br/>Workspace, editor IPC,<br/>menu, CLI args"]
     end
     M -- "dispatch(Request)" --> C
     subgraph C["packages/core (@pc/core)"]
       H["http/routes + router<br/>(Web Request/Response)"] --> S["storage<br/>TinyBase + chokidar"]
       H --> Y["sync: code parser,<br/>Prisma DMMF, OpenAPI"]
       PM["project/model<br/>product-creator.yml + *.pc.yml<br/>(one-time discovery)"]
     end
     S <--> F[("Project folders<br/>docs/product/&lt;component&gt;/*.yml")]
     PM <--> F
     Y --> SRC[("Code, prisma/schema.prisma,<br/>openapi.json")]

Key decisions
-------------

* **One core, one shell.** All domain logic and the API handlers live in ``@pc/core``. Handlers use
  only the Web ``Request``/``Response`` API and are dispatched in the Electron main process via
  ``http/router.ts``.
* **Renderer over IPC.** ``fetch('/api/*')`` is redirected to IPC (``src/renderer/src/api-bridge.ts``);
  navigation uses ``react-router`` (``HashRouter``) with small shims where pages still import
  ``next/navigation`` / ``next/link`` paths.
* **Files are the database.** Catalog entities are YAML files inside the documented project, versioned
  with its code. TinyBase is an in-memory index, chokidar keeps it in sync with the disk.
* **Files are the database for the project model too.** ``product-creator.yml`` (project) and
  ``service.pc.yml`` / ``library.pc.yml`` (components, one per catalog folder) are read on start and
  written by the editor. Discovery from the repository layout runs only on the first open (import) and on
  explicit *Import new from folder*.
* **Stable ids.** Projects and components are identified by UUIDs; slugs and names are editable.
* **Project = folder.** The desktop workspace is just a list of folders (``userData/workspace.json``).
  Storage runs in *manifest mode* (projects/apps come from the project models).
* **Page table.** ``src/renderer/src/routes.tsx`` lists every page once: route, menu, breadcrumbs
  (``crumbs`` is required; ``buildCrumbs`` adds the entry name and a feature's context) and the query
  parameters that are the saved view of the screen (``state``). ``components/Breadcrumbs.tsx`` draws the
  crumbs with Back / Forward (browser history of the ``HashRouter``; the highest index reached is kept in
  ``sessionStorage``, so the history survives a window reload).
* **Goals.** The rules of what serves a goal (a feature's own goals plus those of the streams that have it in a stage;
  a business object through the features that use it) are in ``src/renderer/src/goals.ts``, read by the Goals page
  (``pages/goals.tsx``, the only editor of goals: it saves the whole list with ``editor.updateProject``) and by the
  ``goal`` filter of the features and business objects lists (``goal`` is in their ``state`` of the page table).
  ``goalPlan`` there builds the goal page (``pages/goals-id.tsx``, ``/goals/:id``): streams with the features of their
  stages, features by bounded context, business objects; its crumb (entry kind ``goal``) takes the name from the open projects.
* **Screen state.** The view of a screen lives in its URL query (``useScreenParams`` in
  ``src/renderer/src/screenState.ts``); ``ScreenStateSync`` saves every URL of a screen and, when a screen
  is pushed without parameters of its own (only ``app``), restores the saved ones. Extra fields such as the
  diagram viewport are saved with ``patchScreen``. The main process keeps them in
  ``userData/screen-state.json`` per set of open project ids (``src/main/screenState.ts``,
  ``ScreenStateStore``): a broken file means defaults, projects not used for 90 days are dropped. Nothing
  goes into the project folder.
* **Refresh on catalog writes** (PRODUCTCREATOR-91). The main process keeps sending the
  workspace-changed event for every write; ``src/renderer/src/catalogRefresh.ts`` decides per window:
  the same open projects with the same components fire the refresh event (once per burst of writes,
  ``useOnCatalogRefresh``), and every screen that shows catalog data subscribes and fetches its data
  again in place — the lists, the entry pages, the diagram, the matrix, the validation, the goal page,
  and the shared pieces on entry pages (pending changes, approval gaps, impact, acceptance results).
  An editor screen (feature, stream, workflow) re-reads its entry only while its form has nothing
  unsaved. A project opened or closed or a component added or removed reloads the window (as does a
  change of the interface language, which the main process reloads itself).
* **Security.** ``contextIsolation`` is on; the renderer has no Node access, only the typed ``window.pc``
  bridge (``src/shared/ipc.ts``).

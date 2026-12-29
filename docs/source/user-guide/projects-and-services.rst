Projects, services and libraries
================================

A **project** is one repository. It consists of **components** of two kinds:

* **services** — deployable parts (``frontend``, ``integrations/*`` in Emperor, ``apps/desktop`` in
  Product Creator);
* **libraries** — shared packages used by services (``packages/*``).

Every component has its own feature catalog (features, business objects, workflows, streams) and,
optionally, a code base, a Prisma schema and OpenAPI specifications. Components can depend on each
other (``dependsOn``), usually a service on libraries.

YAML files are the database
---------------------------

Product Creator has no hidden database: everything is stored as YAML files in the project folder and
can be committed together with the code.

.. code-block:: text

   <project>/
     product-creator.yml                        # the project
     docs/product/                              # catalogRoot
       frontend/
         service.pc.yml                         # the "frontend" service
         features/  business-objects/  workflows/  streams/
       packages/shared/
         library.pc.yml                         # the "shared" library
         features/ ...
       integrations/youtrack/
         service.pc.yml

The folder that contains ``service.pc.yml`` / ``library.pc.yml`` *is* the catalog of the component.
Component folders can be nested anywhere below ``catalogRoot``.

First open: one-time import
---------------------------

When a folder without ``product-creator.yml`` is opened for the first time, the model is imported
**once** from the repository layout and written to the files above:

1. package globs are read from ``pnpm-workspace.yaml`` (or ``workspaces`` in ``package.json``);
2. every matching folder with a ``package.json`` becomes a component; folders under ``packages/``,
   ``libs/``, ``shared/`` or ``common/`` become **libraries**, the others **services**;
3. ``workspace:`` dependencies in ``package.json`` become ``dependsOn`` links;
4. ``prisma/schema.prisma`` is used as the DB schema;
5. OpenAPI: spec files (``openapi.{yaml,yml,json}``, ``docs/openapi.*``, ``api/openapi.*``,
   ``public/openapi.json``) are taken **only if committed to git**; if ``package.json`` has a script that
   generates the spec (``openapi:generate``, ``generate:openapi``, ``openapi``, ``swagger``,
   ``docs:generate`` or another script with *openapi*/*swagger* in its name, or a ``build`` script
   that mentions openapi) the **generate command** is prefilled (``pnpm run <script>``; ``npm``/``yarn``
   by lock file) and its output (``dist/openapi.json`` unless the script says ``-o <file>``) is added to the
   specs — see :doc:`interfaces`;
6. the catalog folder is ``docs/product/<component path>`` (existing catalogs there are reused).

A repository without workspaces becomes a single service. After the import, the folder layout is no
longer scanned on start: the YAML files are the source of truth and are edited in the app. New
packages are added with **Import new from folder** (only folders that are not in the model yet).

The home directory and the filesystem root are never imported.

**Without the app: product-creator init.** The same import runs from a terminal, with the same core code, so the files
are the same as after the first open in the app:

.. code-block:: bash

   product-creator init                          # the current folder
   product-creator init ~/git/my-repo --dry-run  # list the files and components, write nothing
   product-creator init --name "My Shop" --slug my-shop --catalog-root docs/product \
       --language en --language ru --issue-url https://example.youtrack.cloud/issue/{id}

``--language`` can be repeated; the first is the source language. ``--issue-url`` is ``tracker.issueUrl`` and needs ``{id}``.
``init`` exits with 1 and writes nothing for an invalid slug or issue URL, a folder that already has ``product-creator.yml``,
a missing folder, the home directory and the filesystem root. Then ``product-creator lint`` and ``product-creator spec`` work on the folder.

Editing in the app
------------------

Open the **Workspace** page (gear icon in the header). For every project:

* **Edit project** — name, slug, description, Sphinx docs folder, catalog root;
* **Add service** / **Add library** — creates ``service.pc.yml`` / ``library.pc.yml`` in
  ``<catalogRoot>/<path>`` (or the folder you enter);
* **Edit** a component — name, slug, kind, source path, code base, Prisma schema, OpenAPI specs,
  dependencies; changing the kind renames ``service.pc.yml`` ↔ ``library.pc.yml``;
* **Remove** — deletes only the component file (the catalog content stays) and removes references
  to it from other components;
* **Import new from folder** — adds components found in the layout that are not in the model.

The services and libraries tables fit the width of the page: in a window 1280 px wide all columns
(name, path, catalog, Prisma/OpenAPI, depends on) and the actions of a row are visible without
horizontal scrolling, and long texts wrap inside their columns.

Every save writes the YAML files first; the app then re-reads the workspace.

Isolated catalogs
-----------------

When several projects are open, every catalog entry belongs to its project (PRODUCTCREATOR-83): the
same entry id in two projects is kept twice, one entry per project, and never mixes. A lookup by id
returns the project's own entry, lists and pages show a project only its own entries, and a change
that adds or removes a project adds or removes exactly that project's entries. References (``calls``,
business objects, workflow steps, field types) resolve within the entry's own project: a reference to
an entry that only another project defines is an unknown-reference error. The same id defined by two
different projects is one ``duplicate_id`` warning in each of the two projects; equal ids inside one
project stay an error. Actions that name an entry by id (Approve, open, save, change lifecycle) also
pass the project or component of that row, including in *All projects*, so the same id in another
open project is never touched (PRODUCTCREATOR-93).

Stable ids (UUID)
-----------------

Projects and components are identified by a **UUID** generated once (on import or creation). It never
changes; ``name`` and ``slug`` can be renamed freely. All references use the UUID: ``dependsOn``, the
**Scope** selector of the header and URLs (``?app=<uuid>`` — a component, or a project for all its
components), and interface references
(``<componentId>#<METHOD> <path>``, see :doc:`interfaces`).

File format
-----------

``product-creator.yml`` (paths relative to the project root):

.. code-block:: yaml

   version: 2
   id: 6dcfe14b-038a-4485-b60f-bf3531d714df
   slug: emperor
   name: Emperor
   description: ERP/CRM
   docs: docs                   # Sphinx docs folder of the project
   catalogRoot: docs/product    # folder with component catalogs
   # product context of the spec (all optional; goals are edited on the Goals page, the rest in Workspace → Edit project or via MCP update_project)
   vision: One place where the product is planned and checked
   goals:
     - id: G1                   # G1, G2, …
       name: Errors visible early  # short name; features and streams name the goals they serve
       description: Planning errors are visible before code is written
   actors:                      # features refer to actors by id
     - id: product_owner        # a-z, 0-9, _
       name: Product owner
       description: Plans features and approves specs
   systems:                     # external systems: emit and consume events, perform stream stages
     - id: glitchtip            # a-z, 0-9, _; not an actor id
       name: GlitchTip
       description: Error tracker (Sentry protocol)
       emits: [glitchtip.issue.created]
       consumes: [app.error.reported]
   glossary:
     - term: Feature
       definition: A business capability of the product
   tracker:
     issueUrl: https://example.youtrack.cloud/issue/{id}   # tickets of entries link here
     kind: youtrack                        # the check of the ticket keys: see Issue tracker below
     url: https://example.youtrack.cloud
     project: PRODUCTCREATOR               # optional: only the keys of this project are checked
     vault: { address: https://vault.example.com, path: secret/data/youtrack, field: token }
     token_env: YOUTRACK_TOKEN

A **goal** has an id, a short ``name`` and an optional ``description`` (both translatable). Features and
streams name the goals they serve in ``goals`` (see :doc:`catalog`); the checks report entries without a goal
and the spec lists what serves each goal. A goal written in the earlier format (``text``) is read with the text
as its name and saved in the new format.

The **Goals** page (in the menu) lists the goals of the project with what serves each of them: the features
(their own and those of the streams that have them in a stage), the streams and the business objects those
features use. It is the only place of the app where goals are edited: add a goal (it gets the next id ``G<n>``),
change its name and description in place (for each other language of the project there are inputs to translate both; they are saved to ``i18n`` of the project, and the *Edit project* translation editor shows no goals), or delete it; the change is saved to ``product-creator.yml``. Deleting a goal that
features or streams name asks first and lists them. The *Edit project* form has no goals. A goal links to the
**Features** and **Objects** lists filtered by it; the *Goal* filter of both lists is part of the saved view of the screen.

``checks`` (advisory or strict design checks, per-check overrides, see :ref:`design-checks`), ``spec``
(language, output folder) and ``screenshots`` (how screenshots of the UI are captured) configure
the generated specification, see :doc:`spec`. ``limits`` (warn and block of work packages and their parts,
edited in *Edit project* by people only, never through MCP) are described in :ref:`size-limits`.

The product context is the first part of a generated spec: why the product exists, what it aims at,
who uses it and the words it uses. Goal ids, actor ids, system ids and glossary terms must be unique (a
system and an actor cannot share an id); system events are dotted names; the tracker URL must contain
``{id}``.

.. _issue-tracker:

**Issue tracker.** The ``tracker`` of the project links the tickets of entries and changes to the tracker (``issueUrl``)
and, with ``kind`` and ``url``, lets Product Creator check the ticket keys in it. ``youtrack`` is the only kind for now; another
kind is refused with the list of the supported ones. ``project`` limits the check to the keys of one tracker project
(``PRODUCTCREATOR-40``, not ``OTHER-5``); a key the tracker does not look up (GitHub ``#12``) is never checked. The settings
**never hold a token**; a token in them is refused when the project is saved. The token comes from the first source that has it:

1. **HashiCorp Vault**: ``vault.address`` and ``vault.path`` (and ``vault.field``, default ``token``) say where the secret is; the
   Vault token comes from the environment variable ``VAULT_TOKEN`` of the app. KV version 1 and 2 are read.
2. **The token file** of the project in the app data folder (``tracker/<project id>.token``, mode 0600), written by **Settings → Issue
   tracker → Save token**.
3. **The environment variable** named in ``token_env``.

**Settings → Issue tracker** edits these settings for the open project (they are saved to ``product-creator.yml``; the window
reloads like after any change of the project), takes a typed token (it goes only to the token file, never into the project, and is not
shown again; *Forget the saved token* removes it), says which source gives the token now, and **Check connection** shows that the
tracker answers and takes the token, or why it does not (``token refused``, ``tracker unreachable``, ``tracker answered with status 500``,
no token).

The ticket keys are checked **on demand only**: the **Check tickets** button of the **Problems** page, ``product-creator lint --tracker``
and the MCP tool ``check_tickets``. Nothing else reaches the tracker. The results are:

* ``unknown_ticket`` (warning): a key of an entry or a change that the tracker does not have;
* ``ticket_resolved`` (info): an approved or draft entry whose keys are all resolved (is it implemented?);
* ``tracker_unavailable`` (info): the tracker cannot be reached, there is no token, or it is refused. This is then the only issue, with the reason.

The answers of the tracker are kept for an hour in the app data folder (keys and their state, never a token), so a second check within the
hour asks the tracker nothing.

**External systems** are services outside the product that take part in its processes: an error
tracker, an issue tracker, the release host. The events a system emits count as emitted and those it
consumes as consumed in the event checks, so a stream can wait for "GlitchTip created an issue" without
inventing a feature for it. A stream stage names systems (or actors) in ``performed_by``. Systems are
edited in **Workspace → Edit project → External systems** and through MCP ``update_project``; their names
and descriptions are translatable. The form has a header row over the columns (id, name, description,
emits, consumes) in the language of the interface, so a filled row still says which field is which.

``docs/product/frontend/service.pc.yml``:

.. code-block:: yaml

   id: 409c4b2b-cf45-4516-b363-ab66ef4e5b47
   slug: frontend
   name: Web UI
   description: Next.js front end
   path: frontend                         # source folder
   codeBasePath: frontend/src             # analysed by "sync from code" (default: path)
   dbSchemaPath: frontend/prisma/schema.prisma
   openapi:                               # committed spec files (list) ...
     - frontend/openapi.yaml
   dependsOn:
     - 8974bf01-4559-4951-98f3-94ee7dcd0013   # UUID of a library
   emits:                                 # runtime events of the running service (optional)
     - web.error.raised

**Runtime events** (``emits``, services only) are events the running service emits by itself, not
through a feature: an unhandled error, a start, a scheduled job. They count as emitted in the event
checks, so a stream can start with "an error happened in the app". An event caused by a feature belongs
to that feature. A library has no runtime events: it runs inside a service, so its events are declared
on that service (``library_emits`` otherwise). Edited in **Workspace → Edit** (*Runtime events*) and
through MCP ``update_component``.

A service whose spec is produced by a command uses the object form of ``openapi``:

.. code-block:: yaml

   openapi:
     spec: integrations/youtrack/dist/openapi.json     # output of the command (string or list)
     generate:
       command: pnpm run generate:openapi              # executed as written
       cwd: integrations/youtrack                       # optional, default: the component's path
       timeoutSec: 120                                  # optional, default 120

All paths (including ``cwd``) are relative to the project root and must stay inside it.
``library.pc.yml`` has the same fields.

Migration from the first format
-------------------------------

A ``product-creator.yml`` without ``version: 2`` (inline ``services:`` list with slug ids) is migrated
automatically on open: UUIDs are generated, the old id becomes the ``slug``, ``dependsOn`` is resolved
to UUIDs, a component file is written into each catalog folder and the root file is rewritten.
Catalogs outside ``catalogRoot`` are placed in ``<catalogRoot>/<slug>`` (shown as a note on the
Workspace page). Review the result and commit it.

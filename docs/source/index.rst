Product Creator Documentation
=============================

**Product Creator (PC)** keeps the logic of a product — its features, data and workflows — as YAML next to
the code, so that people and AI agents plan it together, see planning errors before any code is written, and
get the specification (ТЗ) generated from the same model. Every feature is traceable to its code, tickets
and tests.

It is for product owners who plan and approve what is built, developers who build it and link the code, AI
agents that plan and implement through MCP, CI that checks the catalog on every push, and clients who read
the specification.

**The catalog.** Every service or library of a project has its own catalog folder, versioned with the code:

* **Features** — business capabilities (``<context>.<entity>.<action>``) with requirements, acceptance
  criteria and their ``verify`` commands, the business objects they read and write, the features they call,
  events, tickets and the link to their implementation (``source_file``);
* **Business objects** — the data model with typed fields (entities, value objects, computed results),
  synchronised with the Prisma schema;
* **Workflows** — ordered sequences of features with compensations;
* **Streams** — business processes: stages started and ended by events, with the features, workflows,
  actors and external systems doing their work;
* **Changes** — planned work on approved or implemented entries, reviewed and approved before it is built.

Entries go through a lifecycle (``draft → approved → implemented → deprecated → removed``) with its own
rules at each step. The same validation runs in the editor, in the MCP tools and in the CLI: broken
references, unknown types, duplicates and design problems (cycles, events nobody consumes, data written but
never read …) are reported as soon as they are written, and a save that would add an error is rejected.

**The specification** is generated from the catalog: a document for people (``spec.md`` per project
language, with diagrams) and a bundle for agents (a manifest and one small file per entry). For each change
or feature an agent gets a **work package** with exactly what to build and the checklist that proves it.
``product-creator spec --check`` tells CI whether the committed spec is up to date. Documents for a
client (review, contract, overview, with parties and brands) are laid out from the same model; exporting
them to PDF and HTML from the app is the next stage.

**The desktop app** (Electron, macOS, Windows and Linux) is launched from a project folder and can keep
several projects open at once; a project may consist of several services and libraries (monorepo
``apps/*``, ``packages/*``, ``integrations/*`` …). It lets people browse, edit and approve the catalog without
an agent: lists and forms, Problems and Changes pages, impact of a change, diagrams of events, data and
calls, code sync with the TypeScript sources, schema sync with Prisma, and the services' OpenAPI interfaces.

**The MCP server** in the app gives AI agents the same model: they read the catalog, check a plan
(``validate_plan``), find duplicates and the impact of a change, write changes for approval and build from
work packages, following the working method the server provides (a planner and an implementer; an agent
never approves). Agents on other machines connect through the Emperor relay on `ecooz.net
<https://ecooz.net>`_.

Product Creator describes itself with its own catalog: ``docs/product`` and the generated spec in
``docs/spec``.

Documentation is organized into two sections:

* **User Docs** — how to install and use Product Creator.
* **Dev Docs** — architecture, code layout and workflow for developers of Product Creator.

.. toctree::
   :maxdepth: 2
   :caption: User Docs

   user-guide/index

.. toctree::
   :maxdepth: 2
   :caption: Dev Docs

   developer-guide/index

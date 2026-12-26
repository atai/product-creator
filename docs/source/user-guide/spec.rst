Specification (ТЗ)
==================

Product Creator generates the specification of a product from its catalog: one document for people and
a bundle for AI agents. The catalog is the source; the generated files are never edited by hand.

What is in it
-------------

**For people** — ``<language>/spec.md``, one per project language (see :ref:`spec-languages`):

#. *Product*: description, vision, goals (each with the features and streams that serve it), actors,
   external systems, the diagram *Events and streams* and
   the glossary (``product-creator.yml``, see :doc:`projects-and-services`).
#. *Features* in ``approved``, ``implemented`` and ``deprecated``, grouped by bounded context (the meta line of
   every entry has its status, component, tickets and the dates it was added and changed), with
   the goals it serves (its own and those of its streams), requirements, acceptance criteria, constraints,
   decisions, open questions, business objects and tickets (linked to the tracker). A deprecated field of a
   business object is marked with the field that replaces it. Once a result of an acceptance criterion is recorded
   (see :ref:`acceptance-results`), the feature says how many of its criteria are accepted ("1 of 4 criteria
   accepted") and each criterion with a result is marked accepted, failed or outdated with the date, the version
   and the evidence link; a feature without results shows nothing of it. The chunk of a feature in the agent bundle
   carries ``acceptance`` with the state and the latest result of every criterion (``accepted``, ``failed``,
   ``outdated`` or ``not_accepted``) once a result exists. A reference to an item of another feature
   (``<feature id>#R1``, see :ref:`spec-refs`) is a link to that item; a reference to a feature outside the scope
   of the spec is the name of the feature.
#. *Data*: the diagram *Data flow*, then the business objects with their fields and the features that use
   them.
#. *Workflows* with their steps.
#. *Streams*: goal, KPIs and a table of stages — the events that start and end each, the features and
   workflows doing its work and who performs it (actors, external systems), and a diagram of the stream.
   Drafts are marked by their status; removed streams are left out.
#. *Changes* (when there are any): every draft or approved change (see :ref:`changes`) with, per entry,
   what it adds, removes and changes, every value in full with nested properties and order (a new entry
   shows all its values); an entry with a pending change links to it. Only what is meant for people is
   shown: fields marked for agents (``verify``, ``source_file``, ``code_refs``, ``calls``) are left out, also in
   the subject of the work of a contract. The change page of the app shows everything.
#. *Drafts*: features in ``draft``, apart from the agreed ones.
#. *Problems*: every validation problem of the catalog.

**For agents** — ``agent/``: ``manifest.json`` (product context, the goals with the features and streams
that serve them, counts, ``ready``, the list of entries, all problems) and one small JSON file per feature, business object, workflow and stream (``streams/<id>.json``: stages
with the features, workflows, actors and systems they name, resolved), plus the graph data of the diagrams
(``diagrams/events.json``, ``diagrams/data.json``: nodes, edges and unlinked entries, no layout) and one file
per pending change (``changes/<id>.json``: the work package of the change — per entry only what it adds,
changes or removes, exactly, with nested properties and the order of lists; the context, the checklist and
the issues; the full versions are read with ``get_catalog_entry`` / ``get_change``). A feature file holds
the feature with its acceptance ``verify`` commands and code places, its goals with names, the business objects it uses with
their fields, the features that call it and its workflows; when its items refer to items of other features
(``<feature id>#R1``, see :ref:`spec-refs`) or are referred to, ``references`` lists per item what it refers to
(resolved to a feature and an item) and what refers to it. An agent reads the manifest and loads only
the entries a task needs.

The bundle is in the primary language: translations (``i18n``) are not in it. Its files are measured as
compact JSON (UTF-8 bytes, whatever the indentation of the file) against the limits of the project, see
:ref:`size-limits`: card and diagram files by ``chunk``, change files by ``package`` and its parts, the manifest
by ``manifest``. A file above warn is marked ``overBudget`` in the manifest; above block it is also reported to
the app (the kind of file and its size, nothing of the catalog) and the change file has only the report. A
test generates the bundle of this repository's own catalog, as it is and with every approved change
implemented, and fails when a file is above block; the files above warn are listed.

To build a change or a feature an agent starts from its **work package** (MCP ``get_work_package``,
``/api/work-package``): only what the change adds or changes, the context it touches and the checklist of
``verify`` commands (see :ref:`mcp-skill`). Nothing of it is cut, shortened or left out because of its size:
a package that is too large is not returned at all (see :ref:`size-limits`), and before it is returned every
entry is rebuilt from it and compared with the plan. It is a complete brief: decisions,
constraints and open questions of a new or changed feature come in full, with the description and tickets of
the change and what to update besides the code (the docs folder of the project and the languages whose
translations to keep). The MCP prompt ``implement`` wraps it into the brief of an implementer agent.

Each view gets the fields marked for it in the schema (``x-audience``): people do not see ``verify``,
``source_file``, ``code_refs`` or ``calls``; agents do not see ``owner`` or ``tags``. Removed entries
are left out.

**Diagrams** are `Mermaid <https://mermaid.js.org>`_ blocks inside the Markdown: GitHub and the **Doc**
page draw them, and they stay readable as text. They are built from the model (PRODUCTCREATOR-51):

- *Events and streams*: who emits each event and who consumes it — features, workflows, external systems,
  services with runtime events — and the stages of every stream as a group, each linked (dotted line) to
  the features, workflows and systems doing its work. An event nobody emits or consumes ends in a flag.
- *Data flow*: a thick arrow from a feature to the object it writes, a dotted one from an object to a
  feature that reads it. Value objects are inside their entity; an object used by many features is one
  node with the count.

A feature without links of a diagram's kind is not drawn there; the diagram says how many are left out.
Features that nothing links to the product are reported as ``feature_unlinked`` (*Problems*). Labels are
in the language of the spec; drafts are dashed, entries with problems red.

**Problems are part of the spec.** A model with errors produces a spec that says *Not ready* on top
(``ready: false`` for agents), and every problem is shown next to the entry it belongs to.

Generate
--------

* In the app: **Presentation → Doc** shows the spec; **Write files** writes it.
* In a terminal: ``product-creator spec [project-folder] [--strict] [--language <tag>]``. ``--strict``
  exits with code 1 when the model has errors (the spec is written anyway, marked *Not ready*);
  ``--language`` writes only that language.
* Agents: MCP ``get_spec`` (manifest, one entry, or the human view; ``language`` picks the language of
  the human view), generated on every call.
* Check that the committed spec is up to date: ``product-creator spec --check [project-folder]`` (see
  :ref:`spec-check`). A part of the product: see :ref:`spec-scopes`.

.. _spec-scopes:

Part of the product: scopes
---------------------------

A spec can cover a part of the product instead of all of it, for example one component or one release.
A part is chosen by filters; a value matches any item of its filter and all filters must match:

* ``--component <slug,...>``: entries of these components;
* ``--tickets <key,...>``: entries with these tickets, also the entries a draft or approved change of the
  ticket proposes (a release);
* ``--lifecycle <draft|approved|implemented|deprecated,...>``;
* ``--feature <id,...>``: only these features.

``product-creator spec --tickets PRODUCTCREATOR-19`` writes the part to ``<output>/scopes/_<name>``; the
name is readable and the same for the same filter in any order. A filter that is used often is saved as a
**scope** in ``spec.scopes`` of ``product-creator.yml`` (on the Spec tab of the Documents page: choose *A filter…*, fill it in and
*Save as a scope*; or ``update_project``): ``product-creator spec --scope release-1`` writes it to
``<output>/scopes/release-1``. ``--scope`` together with a filter is a usage error. A scope that no
document uses can be deleted; a scope that a document uses is named in the message.

The spec of a part has the objects its features use (with their value objects at any depth), the
workflows and streams they are in (whole, with the parts outside the scope shown by name and marked) and only
the goals, actors and systems that are used. The section **Outside this scope** lists by name the
features outside that the selected ones call or are called by; they are not described. The spec says on
top that it is a part and not the whole product, and so does the manifest of the agent bundle. A scoped spec uses
the screenshots there are and captures none. Writing a scope changes nothing else; writing the whole spec keeps
the scopes. On the Spec tab of the Documents page and in ``get_spec`` (``scope``, ``components``, ``tickets``, ``lifecycles``,
``features``) the same choices work.

.. _spec-check:

Is the committed spec up to date?
---------------------------------

``product-creator spec --check`` generates the whole spec and every scope in memory and compares them with the
files in the output folder. It writes nothing, captures no screenshots and runs no project command. Exit code
``0``: up to date; ``1``: out of date or never written (with ``--strict`` also when the model has errors);
``2``: usage or project error. Missing translations do **not** fail the default check; pass
``--fail-untranslated`` to exit ``1`` and print the count when any texts are still untranslated. It lists every
missing, different (with its first different line) and extra file, names a manifest that cannot be read, and
shows the command that updates the spec. Line endings do not matter; images are not compared, but whether an
image exists is. Only files the generator owns are compared.

The same catalog gives the same bytes on any computer: the sort order is always English, and the output has
no absolute paths and no times. This repository runs ``pnpm spec:check`` in CI after the catalog lint.

Settings
--------

In ``product-creator.yml`` (or **Workspace → Edit project**; goals on the **Goals** page):

.. code-block:: yaml

   languages: [en, ru]   # content and spec languages; the first is primary (default [en])
   spec:
     output: docs/spec   # where the files are written, relative to the project (default docs/spec)

``output`` must be inside the project and must not overlap the catalog. Writing replaces every
``<language>/spec.md`` and ``agent/`` in that folder and keeps other files there. The folder is
independent of the Sphinx documentation. The older ``spec.language`` is read as a one-language list.

.. _spec-languages:

Languages
---------

A project lists its languages in ``languages`` (**Workspace → Edit project → Languages**, or MCP
``update_project``). The first is the *primary* language: the normal fields of every card are written in
it. Other languages are optional translations.

**Translating.** When a project has more than one language, the forms of features, business objects,
workflows and the project show language tabs. The primary tab is the normal form. Another tab lists only
the texts that can be translated — names, descriptions, requirement and acceptance texts, constraints,
decisions, questions, screen captions, field descriptions, the vision, goals, actors and glossary — each
with the primary text above its input. An empty input means *not translated*. Ids, links, types and the
structure are edited on the primary tab only. The feature page has the same tabs to read a translation.

Translations are stored in the same file, in ``i18n``; list items are addressed by their id:

.. code-block:: yaml

   name: Create order
   requirements: [{ id: R1, text: The buyer sees the total }]
   i18n:
     ru:
       name: Создать заказ
       requirements: { R1: { text: Покупатель видит сумму } }
       _source: { name: 3f2a91c0, requirements: { R1: { text: 9c1b77d2 } } }

``_source`` is written by Product Creator: a fingerprint of the primary text each translation was made
from. When the primary text changes, the translation is reported as stale (*Problems*,
``translation_stale``) until it is updated. A translation of an item that no longer exists
(``translation_orphan``) and a language that is not in ``languages`` (``translation_unknown_language``)
are reported too. A missing translation is not a problem of the model: it is listed apart (below).

**Texts that are not translated.** For a language of the project the missing texts (no translation; the spec shows
the primary text, marked) and the stale texts are listed with their entry, the field path and the primary text:

* the **Problems** page has a *Translations* select. With a language chosen it shows the translation problems of
  that language only (the stale and orphan translations of the others are hidden) and the list of the missing texts
  with their count, which equals the number the spec of that language reports. The id of an entry opens it; for a
  feature the form opens in that language at the field. The list shows a hundred texts at a time (*Show more*);
* ``GET /api/translations?project=<id>&language=ru[&state=missing|stale][&limit=&offset=]`` and the MCP read tool
  ``list_translations`` return the rows (``kind``, ``id``, ``component``, ``path``, ``state``, ``text`` and, for a stale
  text, ``translation``) with the totals ``missing``, ``stale`` and ``total``. ``path`` is written as it is: an agent
  translates the ``text`` and sends it in ``i18n.<language>.<path>`` of the entry with ``apply_plan`` or
  ``update_catalog_entry``, and a text of the product context with ``update_project``. The primary language and a
  language the project does not have are refused with the languages to translate into.

**The spec per language.** ``product-creator spec`` writes ``<output>/<language>/spec.md`` for every
language. Headings and labels exist in English, Russian and German; other languages get English labels.
Text that has no translation is shown in the primary language and marked with it (``… [EN]``); the
header of the spec counts these texts. The agent bundle is written once, in the primary language, and
carries the ``i18n`` blocks as they are. The **Doc** page has a language select.

.. _spec-screenshots:

Screenshots
-----------

A product with a UI gets screenshots in its spec. Product Creator does not drive a browser itself: the
project brings its own capture command (Playwright, Cypress, a script — anything), and Product Creator
runs it with the services it needs.

**What to capture** — ``screens`` of a feature (form section *Screens*, or YAML):

.. code-block:: yaml

   screens:
     - id: S1                          # S1, S2, … per feature
       title: The order form           # caption in the spec
       path: /orders/new               # route, relative to screenshots.baseUrl
       wait: form                      # hints for the capturer (optional):
       actions:                        #   selectors to wait for, click or fill before capturing
         - click: "#add-line"
         - fill: ["#line-0 input", "Coffee"]
       element: main                   #   capture one element instead of the page
       viewport: [1280, 800]

**How to run** — ``screenshots`` in ``product-creator.yml``:

.. code-block:: yaml

   screenshots:
     baseUrl: http://localhost:3000    # passed to the capturer as PC_BASE_URL
     env: { NODE_ENV: test }           # added to every command
     setup:                            # run to completion, in order (migrate, seed, build)
       - command: pnpm db:reset && pnpm db:seed
         timeoutSec: 300
     start:                            # long-running, in the background; the run waits for readyUrl
       - command: docker compose up web api
         readyUrl: http://localhost:3000/health
         readyTimeoutSec: 180
     capture:                          # the project's capturer
       command: pnpm e2e:screens
       cwd: e2e
     teardown:                         # always, also after a failure or a cancel
       - command: docker compose down

Commands run in the project folder (or ``cwd`` inside it) with the PATH of your login shell; each has a
timeout (default 300 s). Background services are stopped after the capture.

**The contract.** Product Creator writes ``screens.request.json`` into the screenshots folder and passes
its path in ``PC_SCREENS_REQUEST`` (also ``PC_SCREENS_OUTPUT`` and ``PC_BASE_URL``):

.. code-block:: json

   { "format": "product-creator.screens/1", "baseUrl": "http://localhost:3000",
     "output": "/repo/docs/spec/screens",
     "screens": [ { "feature": "shop.order.create", "id": "S1", "title": "The order form",
                    "path": "/orders/new", "wait": "form", "file": "shop.order.create/S1.png" } ] }

The capturer writes each image to ``<output>/<file>`` and a result ``<output>/screens.json``:
``{ "screens": [ { "feature": "…", "id": "S1", "file": "…", "ok": true } ] }`` (``ok: false`` with
``error`` for a screen it could not capture). Images of screens that are no longer declared are removed.

**When.** ``product-creator spec`` captures first when ``screenshots`` is configured; ``--no-screens``
uses the images that are there. In the app: **Doc → Capture screenshots** (with the log and *Cancel*).
Agents: MCP ``capture_screens``. Quitting the app during a capture cancels it but waits until the
background services are stopped and the teardown commands have run (up to their timeouts); a
notification says so. The images are written to ``<spec.output>/screens`` and committed with
the spec.

**Per language.** With ``screenshots.perLanguage: true`` the capture runs once per project language:
``screens.request.json`` gets ``"language"`` and the commands get ``PC_SCREENS_LANGUAGE``; images of the
other languages go to ``screens/<language>/``. A spec uses the images of its language and falls back to
those of the primary language. Product Creator's own capturer starts the app with that interface
language (``PC_UI_LANGUAGE``).

**In the spec** each screenshot appears under its feature with its caption. A declared screen without an
image (never captured, or the capture failed) is shown as *no screenshot yet* and listed as a warning in
*Problems*.


.. _size-limits:

Size limits: go, warn and no-go
-------------------------------

A plan that is too large, or a package that is incomplete, must never reach an implementer: an agent that sees
only part of a plan builds the wrong thing. So the work package of a change or a feature and the files of the
agent bundle are measured, and nothing is ever cut to fit.

Sizes are UTF-8 bytes of compact JSON (Cyrillic counts two bytes a letter). Measured are the package; each
planned entry (feature, business object, workflow, stream) whole, without translations and storage dates; each
item with an id or a name inside it (a requirement, a criterion, a decision, a stage, a field, ...); and the
number of criteria to verify. Each limit has **warn** and **block**: up to warn is *go*, above warn *warn*,
above block *no-go*, and the worst part decides. The defaults, warn / block:

.. list-table::
   :header-rows: 1

   * - Limit
     - What it measures
     - warn / block
   * - ``package``
     - the work package of a change or a feature (and the change file of the bundle)
     - 30000 / 200000
   * - ``feature``, ``stream``
     - a whole planned feature or stream
     - 8000 / 40000
   * - ``business_object``, ``workflow``
     - a whole planned business object or workflow
     - 4000 / 20000
   * - ``item``
     - one item with an id or a name inside an entry
     - 800 / 4000
   * - ``criteria``
     - the number of acceptance criteria to verify
     - 30 / 200
   * - ``chunk``
     - a card or diagram file of the agent bundle
     - 16000 / 64000
   * - ``manifest``
     - the manifest of the agent bundle
     - 64000 / 200000

The report has the verdict and every part over a limit: what it is, its size, the limit and what to split. An
incomplete package (an entry that cannot be rebuilt from it, ``package_incomplete``) and an invalid limit are
always no-go.

**With no-go nothing hands over the work.** The MCP prompt ``implement`` is an error, and ``get_work_package``,
``/api/work-package`` and the change file of the agent bundle (``get_spec``, ``product-creator spec``, the
written ``changes/<id>.json``) have only the report, for a change and for a feature. There is no override: the
plan is split into smaller changes or entries, or a person raises the limit. A **feature** that a live
change (draft or approved) proposes is no-go for as long as that change is, whatever its own size: its package
would hold the planned text of the blocked change. The report of the feature names the change that blocks it
and that change's parts; if several changes propose the feature, one no-go change is enough. A feature that
no live change proposes, or whose changes are only warn, is judged by its own size; a feature that only
appears as context (an object's fields, the name of a called feature) is never blocked by another change.
Once the change is made smaller, dropped or implemented, or the limit is raised, it works at once. Reading and editing the catalog
(``get_change``, ``get_catalog_entry``, the change page, ``apply_plan``) is not a hand-over and works as always,
so a too large plan can be seen and fixed; ``validate_plan`` and ``apply_plan`` with a ``change`` return the
report of the whole change as it will be stored, and a no-go draft is written all the same. The **change page**
shows the report with the size verdict in the summary strip and next to *Approve*: warn as a notice, no-go with the words that the work cannot be handed
over.

The limits are in ``product-creator.yml`` and **only people change them**: *Edit project* has a table *Size
limits* (empty means the default), and MCP ``update_project`` refuses ``limits``. ``get_project`` shows the
limits in use and which are overridden. Any value can be set alone, the rest keeps the defaults:

.. code-block:: yaml

   limits:
     package:
       warn: 40000        # block stays 200000
     item:
       block: 5000

A value is a positive whole number and warn is not above block. An invalid value (a text, zero, a fraction, an
unknown limit, warn above block) is no-go and is named in every report; the default is not used in its place.
The project still opens, the form shows the invalid values and a person corrects them there. Saving other
project settings never drops or rewrites the limits, valid or not. A change of the file applies at once.

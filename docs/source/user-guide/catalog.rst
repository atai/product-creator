Feature catalog
===============

The catalog of a service lives in its ``catalog`` folder as YAML files, one entity per file, and is
versioned together with the code:

.. code-block:: text

   docs/product/<service>/
     features/           # features        (<context>.<entity>.<action>.yml)
     business-objects/   # business objects (data model)
     workflows/          # sequences of features
     streams/            # multi-stage business processes
     .sync-mapping.json  # code function ↔ feature mapping (written by code sync)

The YAML files are the source of truth: the app, the MCP server and the CLI read and write them, and
you can edit them by hand or review them in git.

Files are validated with JSON Schemas (``packages/core/schema/*.schema.json``) and reloaded
automatically when they change on disk.

The open screens of the app follow the catalog without your help (PRODUCTCREATOR-91): a write —
yours or an agent's over MCP — makes the open screens fetch their data again in place, so scroll
position, focus and unsubmitted input are kept. An open form keeps its input: the editor screens
(the feature, stream and workflow forms) re-read their entry only while the form has nothing
unsaved. The window reloads only when the set of open projects or the components of a project
changes, or the interface language changes.

.. _features:

Features
--------

A **feature** is one business capability of the product (what a user or another service can do) and
its link to the code. It used to be called a *function*; it was renamed so it is not confused with
functions in code.

.. code-block:: yaml

   id: crm.contacts.create
   name: Create contact
   bounded_context: crm
   entity: contacts
   action: create
   owner: sales-team
   lifecycle: implemented       # draft | approved | implemented | deprecated | removed
   description: Creates a CRM contact
   tags: [crm]
   emits: [contact.created]     # events → dependency graph
   consumes: []
   apis:
     - method: POST
       path: /api/crm/contacts
   calls: [database.database.getuserfromsession]   # features it uses
   source_file: app/api/crm/contacts/route.ts   # trace to the implementation
   objects:                     # business objects it reads or writes ({ id, access }, not bare strings)
     - id: contact
       access: write            # read | write
   code_refs:                   # other places of the implementation (UI, API, CLI), any component
     - component: web           # component slug
       file: pages/contacts/new.tsx
       role: UI
   tickets: [CRM-42]            # tracker issues; linked with tracker.issueUrl of product-creator.yml
   goals: [G1]                  # goals of the product it serves (product-creator.yml)
   links_check: auto            # who checks the links with the code: agent (default) | auto

``goals`` answers why the feature exists: the ids of the product goals it serves (see
:doc:`projects-and-services`). A feature in a stage of a stream also serves the goals of the stream.

``source_file`` and ``calls`` are the link to the implementation; :doc:`sync` fills them in.
``source_file`` is the main file in the feature's own component; a feature that also lives elsewhere
(a UI page in another component, a CLI command) lists those places in ``code_refs`` and names no symbol: a symbol is code the feature owns and lies in the component of the feature (``code_owner_outside_component``).
Both are relative to the code base of their component (``codeBasePath``, or its folder when not set). A
file outside the code base, such as a build script, a config or a CI workflow, is linked with ``../``:
from the code base ``apps/desktop/src``, ``../scripts/sourcemaps.mjs`` is
``apps/desktop/scripts/sourcemaps.mjs`` and ``../../../.github/workflows/release.yml`` is the workflow in
the root of the repository. A path never leaves the project root: an absolute path, or one that leads
outside the root, is reported as ``code_path_outside_project``.
``objects`` drives impact analysis: a change of a business object shows the features and workflows it
affects.

.. _links-check:

Link check mode
~~~~~~~~~~~~~~~

A feature and a business object say who checks their links with the code, with ``links_check``:

* ``agent`` (the default, also when the field is absent): an agent reviews the links. The feature form and the
  business object form show it as *Link check*; choosing ``agent`` removes the field from the file.
* ``auto``: Product Creator compares the links with the code, and the differences are model problems.

In ``auto`` the **calls** of a feature are compared with the calls of its code. The code of a feature is its
symbols: the ``code_refs`` entries that name a ``symbol`` (the symbol must be exported by its file), and all
exported functions of its ``source_file`` when no other feature has the same ``source_file``. The calls of the
code are the calls from the bodies of the symbols to functions imported from other files of the project, found
by the import path and the name, never by the name alone (``tsconfig.json`` paths are followed). A call of a
function that belongs to no feature is followed into that function, so a helper does not hide a call. A call of
a symbol of another feature is a call of that feature. The body of a symbol declared as a constant is its whole
initializer, so ``export const POST = factory((x) => helper(x))`` has the calls of ``factory`` and of ``helper``.
A path ``/api/...`` given as an argument of a call (``fetch``, the ``api`` helper, a local helper; a string, the
static start of a template, also when its placeholder follows the last segment directly (``/api/orders${query}`` is
``/api/orders``), each branch of a conditional, or the path a helper of no feature returns, as in ``fetch(url())``;
the query is ignored) leads to the route
``routes/<pattern>/route.ts`` that matches it (``[name]`` segments match any segment) and to its handler for the
method of the call (``fetch`` without a method means ``GET``; a call that gives no method reaches every handler
the route exports). Calls through IPC, MCP tool calls of an agent and events are not followed: a feature that
calls through them stays in ``agent``. Only TypeScript is read.

* ``code_call_missing``: the code calls another feature, and ``calls`` does not list it. The problem names the
  file and the line of the call.
* ``code_call_extra``: ``calls`` lists a feature that the code does not call.

In ``auto`` the **fields** of a business object are compared with its model in the Prisma schema of its
component (``dbSchemaPath``, else ``prisma/schema.prisma`` or ``schema.prisma`` in the component folder). The
model is the one whose name or ``@@map`` is a name in the ``tables`` of the object; a ``@map`` name counts as
the model's name of the field.

* ``code_field_missing``: the model has a field that ``fields`` does not list.
* ``code_field_extra``: ``fields`` lists a field the model does not have.

``auto`` cannot work for a feature without symbols, a source file that is not TypeScript, an object of kind
``value`` or ``computed``, an object without a table, a component without a Prisma schema, or a model that is
not found. That is ``links_check_unavailable`` (intended error; a design check, so a save that sets such an
``auto`` adds the error and the save guard rejects it in a strict project). The objects a feature uses and the
texts of a feature are not compared with the code, also in ``auto``: they stay with the agent review.

The comparison reads code, so it runs only where the problems of the catalog are shown: the **Problems** page,
``validate_catalog`` and ``product-creator lint``. Saves, plans and specs do not run it. A file is parsed again
only when its content changed.

.. _lifecycle:

Lifecycle
~~~~~~~~~

Features and business objects have the same statuses. Each status has its own rules; the checks that
enforce them come with the design checks (`PRODUCTCREATOR-34
<https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-34>`_).

.. list-table::
   :header-rows: 1
   :widths: 14 30 56

   * - Status
     - Meaning
     - Rules
   * - ``draft``
     - Being worked out
     - Design problems are warnings, so planning is never blocked. In a spec: a *drafts* section, not
       a task for an agent.
   * - ``approved``
     - Spec agreed, ready to build
     - Description, at least one requirement, every requirement covered by acceptance, no open
       questions, no calls to draft features. The contract an agent builds against.
   * - ``implemented``
     - In the code
     - ``source_file`` exists; references only to implemented or deprecated entries; criteria
       without ``verify`` are a warning. Code that disappeared (stale in code sync) is an error.
   * - ``deprecated``
     - Still in the code, not for new work
     - New references to it are a warning; impact shows who still depends on it.
   * - ``removed``
     - Gone from the code, kept for history
     - Nothing may reference it. Left out of specs, the graph and the matrix.

.. _entry-dates:

Dates of entries
~~~~~~~~~~~~~~~~

Features, business objects, workflows, streams and changes carry ``created`` (when the entry was added) and
``updated`` (when its content last changed), as ISO 8601 date-time in UTC (`PRODUCTCREATOR-59
<https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-59>`_):

.. code-block:: yaml

   created: 2026-11-28T17:46:42Z
   updated: 2026-11-29T08:00:00Z

* The storage sets them on every save — from the app, MCP, ``apply_plan`` and implemented changes. Values
  sent by a client are ignored; a save that changes nothing keeps both dates.
* Entries saved before the dates existed have none until their next change (no backfill from git).
* Proposed versions in a change carry no dates; implementing the change stamps the entries. Dates are not
  part of the difference of a change and never make it stale.
* Entry pages show *Added* and *Changed* (local time); lists can be sorted by the last change. The spec
  shows both in the meta line of an entry; the agent bundle carries the fields.

.. note::

   Editing the YAML by hand, outside the app, does not update the dates: the catalog is meant to be edited
   through Product Creator (the app or MCP). The app does watch the project folder, though: files changed
   outside it (an agent, git, an editor), also ``product-creator.yml`` and the component files, are read
   again without a restart, including component folders that disappear and come back.

.. _changes:

Changes of existing entries
~~~~~~~~~~~~~~~~~~~~~~~~~~~

The lifecycle belongs to a whole entry, so new work on an entry that is already ``approved`` or
``implemented`` is planned as a **change** (`PRODUCTCREATOR-44
<https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-44>`_): ``changes/<id>.yml`` in a component catalog holds the
proposed versions of the entries it touches (features, business objects, workflows, streams; new ones and
removals too) and goes ``draft → approved → implemented`` on its own. The entries stay as they are — an
implemented feature stays implemented — until the change is implemented. One change per task; its id is
usually the ticket key.

.. code-block:: yaml

   change: PRODUCTCREATOR-47
   name: Catalog change lifecycle as a stream
   lifecycle: draft
   tickets: [PRODUCTCREATOR-47]
   entries:
     - kind: feature
       id: mcp.plan.check
       op: upsert            # or delete
       base: 3f2a91c0e4b7    # fingerprint of the entry when it was proposed
       data: { ... }         # the full proposed entry
     - kind: stream
       id: catalog.change_lifecycle
       component: <component id>   # where a new entry goes
       data: { ... }

* **Plan into a change**: MCP ``apply_plan`` / ``validate_plan`` with ``change`` (an id, or id, name,
  description, tickets), or ``POST /api/apply-plan`` with ``change``. A plan is checked against the
  *planned model*: the catalog with the other draft and approved changes applied.
  A plan that changes the entries of an **approved** change makes it a draft again: an agreed scope never
  changes without a new approval (the answer of ``apply_plan`` says so). Proposing the same versions again
  keeps the approval. A plan into a change also warns (``change_ticket_key``, never an error) for a touched
  feature whose ``tickets`` do not carry the key of the change — a change id that extends a ticket with a
  suffix (``PRODUCTCREATOR-86-detail``) carries the ticket, so it warns nothing; the ticket stays the way the
  work is traced back from the feature.
* **Checks** (shown on the change, in *Problems* and in the spec): what the change brings to the planned
  model (the same model and design checks, at most warnings while the change is a draft);
  ``change_stale`` — the entry was edited after the proposal (the proposal would overwrite the edit:
  propose it again); ``change_conflict`` — two changes propose the same entry;
  ``change_unknown_entry`` — a removal or an edit of an entry that does not exist.
* **Review**: **Changes** lists the changes. A change page has a summary strip (entry counts, added
  requirements and criteria, issues, size verdict, reviewed progress), a sidebar of entries with status,
  delta and a pre-approval checklist, a structured specification for a new entry, and a Before / After
  comparison with word-level highlighting for a modified entry. Long values stay foldable and complete.
  Each entry has *Reviewed* and *Question* kept in the local UI state. A sticky bar shows reviewed
  progress, *Next unreviewed*, *Drop* and *Approve change*; *Back to draft* and *Implement* stay
  available. A dropped change has *Back to work*, which makes it a draft again (it needs a new approval).
  Under the buttons a notice shows the size of the plan above warn, and with no-go says that the work
  cannot be handed over to an implementer and what is too large (:ref:`size-limits`); approving is still
  possible. An entry with a pending change shows a banner with a link.
* **Implement** (when the code is done): the proposed versions are written into the entries at once (or
  nothing is written), and the change becomes ``implemented`` and stays as the record of what changed. A
  draft, stale or conflicting change is refused.
* **What the entries become.** An entry proposed as ``draft`` is written as ``approved``: you approved it with
  the change, so its plan is no longer open to direct edits. Every other lifecycle is written as proposed, and
  implementing never sets ``implemented``: that is done when the code is built and verified. The change keeps
  the entries as they were written, and an earlier implemented change is not touched. The page of a draft or
  approved change shows this: such an entry shows ``approved`` with a note that approving the change also
  approves it, and the stored proposal stays a draft until then. The checks of a change (problems on the
  change, a strict mode that refuses to implement it) see the entries as they will be after implementing, so a
  gap of a new draft entry (for example a requirement without acceptance criterion) shows before you approve;
  on a draft change it is only a warning.

.. _feature-spec:

Spec of a feature
~~~~~~~~~~~~~~~~~

The same file holds what the feature must do: the content of the specification (ТЗ) for people and
agents. All spec fields are optional; fill them as the feature matures.

.. code-block:: yaml

   actors: [sales manager, CRM import job]   # who uses the feature
   requirements:                # one testable statement per item
     - id: R1
       text: A manager creates a contact with name and e-mail
       priority: must           # must | should | could (default must)
     - id: R2
       text: A duplicate e-mail is rejected with a message naming the existing contact
   acceptance:                  # how to check that it is done
     - id: A1
       covers: [R1]             # requirements this criterion checks (R1, or other.feature.id#R1 of another feature)
       given: a manager on the contacts page
       when: they submit name and e-mail
       then: the contact is listed and contact.created is emitted
       verify: pnpm test contacts.create     # command or test that checks it (for agents)
     - id: A2
       covers: [R2]
       text: Creating a contact with an existing e-mail returns 409 and the existing id
   constraints:                 # non-functional, measurable where possible
     - id: C1
       kind: performance        # performance | security | reliability | compatibility | usability | compliance | other
       text: Responds in under 300 ms for 100k contacts
   decisions:                   # what was decided and why
     - id: D1
       decision: E-mail is unique per workspace, not globally
       reason: Agencies manage several clients with the same contacts
       date: 2026-11-28
       status: accepted         # accepted | superseded
   open_questions:              # not answered yet ({ id, question }, not bare strings); an answered question becomes a decision
     - id: Q1
       question: Merge duplicates automatically on import?
       owner: product

Item ids are local to the feature and use a fixed prefix per list: ``R``, ``A``, ``C``, ``D``,
``Q`` followed by a number. Elsewhere they are referenced as ``<feature id>#R1``. Do not reuse the id
of a removed item. An acceptance criterion has ``then`` (with ``given`` / ``when``) or a one-sentence
``text``.

.. _acceptance-results:

Acceptance results
^^^^^^^^^^^^^^^^^^

A criterion says how to check a feature; its **result** says whether it was checked and what came out. A result
names the criterion, the **way** (*run*: the ``verify`` command was run; *manual*: a person checked it; *external*:
checked in another system), the **outcome** (pass or fail), the **version** it was checked on (a release, a commit or
a build), who recorded it and, optionally, the **evidence** (an http(s) link, or a file of the repository that
exists) and a note. The date is set when the result is saved.

The state of a criterion comes from its latest result:

- **accepted**: the latest result passed and the criterion (its text and ``verify``) is as it was then;
- **failed**: the latest result failed;
- **outdated**: the criterion changed after its latest result, so it has to be checked again;
- **not accepted**: no result yet.

On the page of a feature every criterion shows its state with the date, version and evidence link of the latest
result; *History* opens all results of the criterion. *Record result* opens a short form (way, pass or fail, the
version, filled with the version of the project, evidence, note); a result that is refused (an empty version, an
evidence file that does not exist) shows the reason at its field. An agent records a result with
``record_acceptance`` and reads the states with ``get_acceptance`` (see :doc:`mcp`).

The results are kept next to the catalog of the component, apart from the feature:
``<catalog folder>/acceptance/<feature id>.yml``, in the order they were recorded, each with a fingerprint of the
criterion it was recorded for. Saving a result changes neither the feature file nor its dates, status or approval.
The spec shows the states (see :doc:`spec`), and a design check reports implemented features with failed or
outdated criteria (``criteria_not_accepted``).

.. _spec-refs:

References to items of other features
^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

An item refers to an item of another feature as ``<feature id>#<kind><n>`` with the kind ``R``, ``A``,
``C``, ``D`` or ``Q`` (for example ``validation.model.validate#R1``). A reference is found in the texts of
requirements, criteria, constraints, decisions and questions as it is written (a reference inside
```code``` is an example and is left alone), and three fields hold it:

.. code-block:: yaml

   requirements:
     - id: R3
       text: A contact list shows what contacts.import#R2 imports
       refines: [contacts.import#R2]     # requirements of other features this one details
   acceptance:
     - id: A1
       covers: [R1, contacts.import#R2]  # R<n> of this feature or <feature id>#R<n> of another
       then: the imported contacts are listed
   decisions:
     - id: D2
       decision: E-mail is unique per workspace
       supersedes: [D1, contacts.import#D4]   # D<n> of this feature or <feature id>#D<n>
       status: accepted

``covers`` and ``refines`` take requirements (``R``), ``supersedes`` takes decisions (``D``). A requirement
that a criterion of another feature covers counts as covered: it has no ``requirement_not_covered``.

The checks (see :ref:`validation`):

* ``unknown_spec_ref``: the feature or the item does not exist, or the kind does not fit the field. It is an
  error in a field (``covers``, ``refines``, ``supersedes``) and a warning in a text.
* ``superseded_not_marked`` (warning): a decision that an accepted decision replaces is not marked
  ``status: superseded``.

The impact of a feature (page of the feature, ``impact_of_change``, ``GET /api/impact``) lists for each of its
items the items of other features that refer to it; a change that edits or removes a referred item names them
(``spec_refs`` of the plan check). ``GET /api/spec-refs?feature=<id>`` returns the references of the items of
the feature, resolved to a feature and an item, and the items of other features that refer to them.

In the Markdown spec and the documents a reference is a link to the item; a reference to a feature that
is not in the scope of the document is the name of the feature as text. In the agent bundle the chunk of a
feature has ``references`` per item: what it refers to (resolved, with the name of the feature) and what refers to it.

The feature form has a **Spec** section for these lists, and the feature page shows them as a review
surface (outline, reading column, metadata). A reference on the
page is a link that opens the other feature at the item, and each item lists the items of other features
that refer to it. In the form ``refines`` of a requirement and ``supersedes`` of a decision are lists like
``covers`` (comma-separated). In the JSON
Schema every field is marked ``x-audience: human | agent | both``: the generated document for people
leaves out agent-only fields such as ``verify`` and ``source_file``.

Old ``functions/`` folders
~~~~~~~~~~~~~~~~~~~~~~~~~~

Catalogs with a ``functions/`` folder keep working: cards there are read as features, and a saved
card stays in the folder it came from. To move the files to ``features/``:

* in the app, **Workspace** shows a banner *Move to features/* for projects that still have the old
  folder;
* or in a terminal: ``product-creator migrate [project-folder] [--dry-run]``. The command moves the
  files of every component of the project and prints how many were moved; nothing changes inside
  the files (ids and field types are not rewritten). If ``features/`` already has a file with the
  same name and content, the old copy is removed; a file with different content is a conflict: it
  stays in ``functions/`` and is reported. After the move summary it runs a read-only catalog
  validation and prints remaining errors grouped by code (with a few example paths and a short
  hint). The exit code is non-zero when catalog problems remain, including with ``--dry-run``; the
  message says whether file moves succeeded or were only a dry-run.

Business objects, workflows, streams
------------------------------------

* **Business objects** — fields, owner, lifecycle and physical tables; usually produced by
  :doc:`sync` from the Prisma schema and then enriched manually. A business object has a ``kind``:

  - ``entity`` (default) — stored, has its own identity;
  - ``value`` — a structure inside other objects, not stored on its own. A field uses it as its type,
    e.g. ``requirements: feature.requirement[]``; a dotted id makes it a child of ``feature`` in the list;
  - ``computed`` — produced at runtime, not stored (a report, a validation result); ``computedBy`` names
    the features that produce it and is validated like ``calls``.

  Schema sync from Prisma only matches entities: value and computed objects are never updated or
  proposed for deletion. Impact analysis links a computed object and the features that compute it.

  .. code-block:: yaml

     id: feature.requirement
     name: Requirement
     kind: value
     owner: product
     lifecycle: implemented
     fields:
       - { name: id, type: string }
       - { name: text, type: text }
       - { name: priority, type: 'enum<must|should|could>?' }

  A field kept for compatibility is marked ``deprecated: true`` with the field that replaces it
  (``replaced_by``, a field of the same object). The object page and the spec mark it; the form has the
  *Deprecated* checkbox.

  .. code-block:: yaml

     fields:
       - { name: name, type: string }
       - { name: text, type: text?, deprecated: true, replaced_by: name }
* **Workflows** — ordered ``steps`` (feature ids) with optional compensations, a ``lifecycle`` (the
  same statuses as features: a planned workflow is ``draft``), a ``description`` and ``tickets``.
  Business objects can carry ``tickets`` too.
* **Streams** — business processes across stages (PRODUCTCREATOR-43). A stream has a goal, a
  ``lifecycle`` like features, ``tickets``, the ``goals`` of the product it serves, KPIs (``K1``…) and stages (``ST1``…). Each stage starts and
  ends with events and names what does its work: features, workflows, and actors or external systems
  of the project (``performed_by``). Streams are planned (``validate_plan`` / ``apply_plan``), checked,
  translated and shown in the spec like workflows.

  .. code-block:: yaml

     stream: app.error_lifecycle          # <context>.<name>, like workflows
     name: From an error to the fixed release
     goal: Errors of users are found and fixed without their help
     lifecycle: draft
     tickets: [PRODUCTCREATOR-26]
     kpis:
       - { id: K1, name: Releases with readable stacks, target: 100% }
     stages:
       - id: ST1
         name: Caught and scrubbed
         entry_events: [app.error.raised]
         exit_events: [app.error.reported]
         features: [app.error.report]
       - id: ST2
         name: Grouped
         entry_events: [app.error.reported]
         exit_events: [glitchtip.issue.created]
         performed_by: [glitchtip]        # a system of product-creator.yml

Views
-----

* **Features / Objects / Workflows / Streams** — search, filter, create and edit. A feature page
  is a reading and review surface: a sticky header with status, dates, section tabs and *Edit* /
  *Approve*; on a wide screen three columns (outline, a reading column of about 72 characters,
  metadata rail). Requirement rows show the id, formatted text, coverage and a local *reviewed*
  toggle that survives a reload and never writes the catalog. Acceptance cards show covers, the
  verify command and the latest result. An experimental *claim-by-claim* mode, off by default,
  splits a long requirement into numbered claims. The page still shows where the feature is
  implemented, the business objects it uses and what depends on it. The Streams
  list fits the page: a long goal and the KPIs are cut to one line (the full text on hover), so a row
  is one line high.
* **Goals** — the goals of the product with the features, streams and business objects that serve them (each one a link to
  its page); goals are added, changed and deleted here (see :doc:`projects-and-services`). The page honors the **Scope**
  selector of the header (see :doc:`launching`): with a project chosen only the goals of that project are shown; with a
  component chosen every goal of its project stays (a goal belongs to the project, not to a component) and each card lists
  only the features, streams and business objects of that component — a goal without entries of the component stays on the
  screen with dashes. The lists of features and business
  objects have a *Goal* filter: a feature matches when it serves the goal (its own or through a stream), an object when a
  matching feature uses it.
* **Goal page** — *Open* (or the name of a goal) on the Goals page shows the goal and how the product reaches it: the numbers
  of features (how many are implemented, with a bar of their lifecycles), streams, business objects and bounded contexts;
  the streams that name the goal with their stages and the features of each stage; the features that serve the goal by
  bounded context, each marked whether it names the goal itself or serves it through a stream; the business objects those
  features use. Every entry links to its page.
* **Problems** — validation errors and warnings of the catalog (see below), with links to the entries.
* **Presentation → Graph** — the diagram of the catalog in modes (PRODUCTCREATOR-51); the mode, filters and
  focus are part of the address:

  - *Events and streams*: who emits each event and who consumes it — features, workflows, external
    systems, services with runtime events — and every stream as a box of its stages; a dotted line joins a
    stage to the features, workflows and systems doing its work; an event nobody emits or consumes ends in a
    flag. *Stream* shows one stream only.
  - *Data*: a thick arrow from a feature to the object it writes, a dotted one from an object to a feature
    that reads it. Value objects are inside their entity; an object used by many features is one node with
    the count — a click expands it.
  - *Calls and workflows*: ``calls`` (solid) and consecutive workflow steps (dashed).
  - *Unlinked*: features that nothing links to the product (``feature_unlinked``) and objects written but
    never read or read but never written, with the reason and a link to fix it. The other modes never draw
    them; they say how many features they leave out.
  - *Token spent* (PRODUCTCREATOR-64): the tokens agents reported for their runs on changes, grouped by feature,
    change, ticket, role or model (the grouping is chosen on the page and is part of the address and of the
    saved view), largest first, with the total and the reported parts (input, output, cache read, cache write).
    A feature shows its *exact* tokens (runs that named only this feature, and runs that named none in a change
    whose only feature entry is this feature) and its *shared* tokens (the other runs of a change with this
    feature: several features named, or none in a change with several) apart. Changes without records are listed as
    *no data*, never as 0: usage the client did not report is not recorded. A feature, change or ticket links to
    its page (a ticket to the changes of the ticket). The table has a column with a bar and its percent of the
    largest total of the grouping (the largest row is 100%), and the columns *Sent* and *Received* with the bytes
    sent to the agents and received from them (a readable size, a dash for a row without them). A click on a column header sorts by it, a second
    click reverses (the default is the largest first). A switch shows the same grouping as *bubbles*: one bubble
    per row with data, its area in proportion to the total tokens of the row (for a feature exact and shared
    together), with the name and the total; a bubble opens the page of its entry. The view, the grouping and
    the sort are part of the address and of the saved view. The records are kept in the repository, see :ref:`mcp-usage`.

  Filters: bounded context, lifecycle (drafts are dashed). Click opens an entry, right click focuses it with
  its neighbours, hovering lists its problems (red border). **Export PNG / SVG** saves the current view.
* **Presentation → Matrix** — entity × action coverage per bounded context. A feature that is only planned in a live
  change (draft or approved) is in the grid too, marked *new* or *removed* with the id of its change. Agents read
  the same matrix with the MCP tool ``get_feature_matrix`` (see :doc:`mcp`). When several projects are open and
  the same feature id is defined in more than one of them, the workspace-wide matrix and graph keep one row and
  one node per project and name the project (PRODUCTCREATOR-83); a scope shows only its own project's rows,
  without the labels.
* **Presentation → Doc** — the specification (ТЗ) generated from the catalog, see :doc:`spec`.

.. _validation:

Validation
----------

The same checks run in the editor, in the MCP tools and in the CLI, so neither a person nor an agent
can plan something that cannot be built:

.. list-table::
   :header-rows: 1
   :widths: 28 12 60

   * - Code
     - Severity
     - Meaning
   * - ``schema``
     - error
     - The file does not match the JSON Schema of its kind
   * - ``id_pattern`` / ``id_mismatch``
     - error
     - An id does not match the pattern of its schema (features: ``<context>.<entity>.<action>``), or a
       feature id differs from its ``bounded_context`` / ``entity`` / ``action``
   * - ``duplicate_id``
     - error
     - Two files define the same id (in a project, per kind)
   * - ``duplicate_name``
     - warning
     - Two entries of the same kind have the same name
   * - ``unknown_feature``
     - error
     - A workflow step or compensation, or a feature's ``calls``, refers to a feature that does not exist
   * - ``unknown_object``
     - error
     - ``objects`` of a feature refers to a business object that does not exist
   * - ``unknown_type``
     - error
     - A business object field has a type that is neither a scalar (``string``, ``int``, ``DateTime``,
       ``uuid``, ``varchar(255)``, ``Json`` …, also with ``?`` or ``[]``) nor an existing business object
   * - ``compensation_not_in_steps``
     - warning
     - A workflow compensates a step it does not have
   * - ``duplicate_item_id``
     - error
     - Two items of one spec list of a feature (requirements, acceptance …) have the same id
   * - ``unknown_requirement``
     - error
     - An acceptance criterion ``covers`` a requirement id that the feature does not have
   * - ``unknown_spec_ref``
     - error in a field, warning in a text
     - A reference to an item of another feature (``<feature id>#R1``) names a feature or an item that does not exist, or its kind does
       not fit the field (see :ref:`spec-refs`)
   * - ``superseded_not_marked``
     - warning
     - A decision that an accepted decision replaces (``supersedes``) is not marked ``status: superseded``

Streams are validated too: their schema; stage features and workflows must exist (``unknown_feature``,
``unknown_workflow``); stage and KPI ids are unique in the stream; stream ids are unique.

.. _design-checks:

Design checks
~~~~~~~~~~~~~

Besides broken references, Product Creator checks how the product is *planned*. Each design check has
an **intended** severity from the lifecycle rules (see :ref:`lifecycle`); a draft never gets more than a
warning from them.

.. list-table::
   :header-rows: 1
   :widths: 34 10 56

   * - Code
     - Intended
     - Meaning
   * - ``call_outside_dependency``
     - error
     - A feature calls a feature of a component its component does not depend on (dependsOn, transitively)
   * - ``dependency_cycle`` / ``call_cycle``
     - warning
     - Components depend on each other, or features call each other, in a cycle
   * - ``event_not_consumed`` / ``event_not_emitted``
     - warning
     - An event nobody consumes (features, stream stages) or nobody emits (features, workflows, external systems, running services). Reported for a feature that consumes it and for an external system (``systems[i].consumes[j]`` of ``product-creator.yml``); ``validate_plan`` reports these consumers when a plan deletes the only emitter
   * - ``object_never_written``
     - warning
     - An entity is read but no feature writes it
   * - ``object_never_read``
     - warning
     - An entity is written but no feature reads it and no read object holds it as a field. A feature that keeps
       its own state (e.g. code sync and its links) lists the object twice: ``access: write`` and ``access: read``
   * - ``feature_unlinked``
     - warning
     - Nothing links a feature to the rest of the product: no call either way, no workflow step or
       compensation, no stream stage, no event shared with another feature, workflow, system, service or stream,
       and no object shared with another feature. Usually a missing ``objects`` entry or event
   * - ``object_unused`` / ``value_unused``
     - warning
     - No feature or field uses the object; no field uses the value object
   * - ``tables_on_non_entity``, ``computed_without_producer``, ``computed_written``, ``value_in_feature_objects``, ``entity_field_computed``
     - warning
     - Object kinds used against their meaning (value and computed objects are not stored)
   * - ``uses_draft``
     - error
     - An agreed (approved, implemented, deprecated) feature calls a draft or writes a draft object; an agreed workflow has a draft step
   * - ``workflow_step_not_implemented``
     - error
     - An implemented workflow has a step that is not implemented
   * - ``uses_deprecated``
     - warning
     - New work calls or uses a deprecated entry
   * - ``uses_removed``
     - error
     - A removed entry is still referenced (calls, objects, steps, field types, computedBy)
   * - ``missing_description``, ``missing_requirements``, ``requirement_not_covered``, ``open_questions_left``
     - error
     - An agreed feature without description or requirements, with a requirement no acceptance criterion covers, or with open questions
   * - ``acceptance_without_verify``
     - warning
     - An implemented feature has an acceptance criterion without verify
   * - ``criteria_not_accepted``
     - info
     - An implemented feature has acceptance criteria whose latest result failed or is outdated (one problem per feature, naming the criteria); criteria without results are not reported, see :ref:`acceptance-results`
   * - ``missing_source_file``, ``source_file_not_found``, ``code_ref_file_not_found``
     - error
     - An implemented feature without source_file, or its source_file / code_refs file does not exist
   * - ``code_path_outside_project``
     - error
     - A source_file or code_refs path is absolute or leads outside the project root (``../`` may leave only the code base)
   * - ``code_ref_unknown_component``
     - error
     - code_refs names a component that is not in the project
   * - ``api_not_in_openapi``
     - warning
     - An apis entry is not an operation of the component's OpenAPI spec
   * - ``unknown_actor``
     - error
     - A feature names an actor the project does not define (when it defines actors)
   * - ``stream_event_unknown``
     - warning
     - A stream stage waits for an event no feature, workflow, external system or running service emits
   * - ``stream_stage_not_implemented``
     - error
     - An implemented stream has a stage whose features or workflows are not implemented (draft, removed
       and deprecated ones are reported by ``uses_draft`` / ``uses_removed`` / ``uses_deprecated``)
   * - ``unknown_performer``
     - error
     - A stage is performed by an id that is neither an actor nor a system of the project
   * - ``stage_without_work``
     - warning
     - A stage names no feature, workflow or performer
   * - ``library_emits``
     - error
     - A library declares runtime events (``emits`` in ``library.pc.yml``); declare them on the service
       that runs the library
   * - ``unknown_goal``
     - error
     - A feature or stream names a goal that is not in ``goals`` of ``product-creator.yml``
   * - ``feature_without_goal`` / ``stream_without_goal``
     - warning
     - A feature or stream serves no goal (a feature in a stage of a stream counts the goals of the
       stream); not reported while the product has no goals
   * - ``replaced_by_unknown``
     - error
     - A deprecated field of a business object is replaced by a field the object does not have
   * - ``code_call_missing`` / ``code_call_extra``
     - warning
     - A feature in ``links_check: auto`` calls a feature that ``calls`` does not list, or lists a call its code does not make (see :ref:`links-check`)
   * - ``code_field_missing`` / ``code_field_extra``
     - warning
     - A business object in ``links_check: auto`` lacks a field of its Prisma model, or lists one the model does not have
   * - ``code_owner_outside_component``
     - warning
     - A ``code_refs`` entry with a ``symbol`` lies in another component than the feature. A symbol is code the feature owns and lies in its component; an entry in another component (a UI page, a route, a CLI command) names no symbol. Reported in every link check mode
   * - ``links_check_unavailable``
     - error
     - ``links_check: auto`` cannot work for the entry (no symbols, not TypeScript, no table, no Prisma schema, no model)

**Advisory by default.** While the checks are new they are *advisory*: every design check is reported one
level below its intended severity — an intended error is a warning, an intended warning is ``info``. So
they never reject a save, an agent's write or a CI run. The problem shows its intended level (*strict:
error*). Switch a project to the intended levels, or tune single checks, in ``product-creator.yml``:

.. code-block:: yaml

   checks:
     mode: strict                  # advisory (default) | strict
     overrides:                    # per code: off | info | warning | error (wins over the mode)
       event_not_consumed: off
       requirement_not_covered: error

The **Problems** page filters by level (errors / with warnings / everything) and can show design checks
only. In the spec, errors and warnings appear next to the entry; ``info`` only in its *Problems* list.
The *Translations* select chooses a language: its stale and orphan translations stay, those of other languages are
hidden, and the texts that are not translated into it are listed with links (see :ref:`spec-languages`).

A **draft** feature shows the gaps it will have once it is agreed: no description, no requirements, a requirement
without an acceptance criterion, open questions, an acceptance criterion without ``verify``. They are marked
*approval gap* with the level they will have when the feature is approved (the draft's own level stays a warning at most).
The Problems page can show **only approval gaps** (every level), and the page of a draft feature lists them with a link
that opens the form at the field. An approved feature shows the same problems as before, without the mark.

**Saving is guarded.** When you save an entry (in the editor, or an agent through MCP) the catalog is
checked before and after the change. The save is rejected only if it *adds* an error, so a catalog
that already has problems stays editable. The form shows the errors; the *Check* button of the feature
form runs the check without saving.

**From a terminal:**

.. code-block:: bash

   product-creator lint                    # the project in the current folder
   product-creator lint ~/git/my-project --warnings   # also warnings
   product-creator lint --info                         # everything, design hints too
   product-creator lint --catalog docs/product/frontend --json

``lint`` exits with code 1 if there are errors (usable in CI). ``--catalog`` checks one catalog folder
without a project file.

``lint`` never reaches the network. ``lint --tracker`` adds the check of the ticket keys in the issue tracker of the project
(:ref:`issue tracker settings <issue-tracker>`): ``unknown_ticket`` and ``ticket_resolved``, or only ``tracker_unavailable`` with the reason when the tracker
cannot be reached, has no token or refuses it; they are shown at every level. The token comes from Vault, the token file of the
app or the environment variable of the settings (in CI usually the variable). They are warnings and info, so the exit code stays 0.
The **Problems** page has a **Check tickets** button that runs the same check and shows its issues with the others until the next check.

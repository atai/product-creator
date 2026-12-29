MCP server for AI agents
========================

Product Creator can run an `MCP <https://modelcontextprotocol.io>`_ server so that AI agents (Cursor,
Claude, Grok Bot, ChatGPT, …) can read and edit your projects: list services and libraries, read and
change catalog entries, run code sync and generate OpenAPI.

The server is **off by default**. It runs inside the desktop app: it starts with the app (only if you
switched it on) and stops when you quit. It listens on ``127.0.0.1`` only, so other computers cannot
reach it unless you also turn on :ref:`remote access <mcp-remote-access>`.

Turn it on
----------

#. Open **Settings** (button in the header).
#. Tick **Run MCP server**. The status line shows ``running on http://127.0.0.1:47631/mcp``.
#. Choose the **scope**:

   * *read-only* (default) — agents can only read;
   * *read-write* — agents can also create and update catalog entries, run code/schema sync and run the
     OpenAPI generate command of a component.

#. Press **Show** next to **Token** and copy it (or use **Copy config**).

The default port is ``47631`` in the installed app and ``47632`` in a development run (so both can run
together). Change it in the settings if it is taken.

The token is stored in the app's data folder (``settings.json``) and differs between the installed
app and a development run. **Regenerate** creates a new token: older tokens stop working on the next
request. Changing the scope or the token applies from the next request (there are no long-lived MCP
sessions on the server).

Connect an agent
----------------

Every client needs the same two things: the URL ``http://127.0.0.1:47631/mcp`` (use the one shown in
Settings) and the header ``Authorization: Bearer <token>``. The transport is *Streamable HTTP*.

Cursor — in ``~/.cursor/mcp.json`` (all projects) or ``.cursor/mcp.json`` (one project):

.. code-block:: json

   {
     "mcpServers": {
       "product-creator": {
         "url": "http://127.0.0.1:47631/mcp",
         "headers": { "Authorization": "Bearer <token>" }
       }
     }
   }

Claude Code:

.. code-block:: bash

   claude mcp add --transport http product-creator http://127.0.0.1:47631/mcp \
     --header "Authorization: Bearer <token>"

Grok Bot, ChatGPT and other clients: add a custom MCP server / connector with the same URL and
bearer token. A client that runs on the same computer uses the ``127.0.0.1`` URL; a client on another
machine needs :ref:`remote access <mcp-remote-access>`.

Quick check without a client — the settings screen offers **Copy curl check**; a successful answer is a
JSON ``initialize`` result with ``"serverInfo":{"name":"product-creator"}``.

What agents can do
------------------

Agents only see projects that are **open in the workspace**; every tool takes the project (id, slug or
name from ``list_projects``) as an argument.

.. list-table::
   :header-rows: 1
   :widths: 28 12 60

   * - Tool
     - Scope
     - What it does
   * - ``list_projects``
     - read
     - Open projects with component counts
   * - ``open_project``
     - write
     - Asks the owner to open a folder as a project. The app shows its own dialog; the workspace changes
       only after the owner agrees. ``timeout_seconds`` (10 to 600, default 30) is how long the dialog
       waits; then it closes. A refusal, or no answer in time, leaves the workspace as it was and is
       returned as ``declined`` or ``timeout``. The dialog says when ``product-creator.yml`` and
       ``*.pc.yml`` will be written into the folder
   * - ``close_project``
     - write
     - Asks the owner to close a project of the workspace, with the same dialog and answers. The files of
       the project stay on disk
   * - ``list_components``
     - read
     - Services and libraries of a project: paths, code base, DB schema, OpenAPI settings
   * - ``list_catalog``
     - read
     - Features, business objects, workflows or streams of a project/component (filter, paging).
       Features carry their ``source_file`` link. ``kind: function`` is accepted as the old name of
       ``feature``
   * - ``get_catalog_entry``
     - read
     - Full card of one entry
   * - ``list_interfaces``
     - read
     - OpenAPI operations of the services
   * - ``get_openapi_status``
     - read
     - Which components can generate a spec, spec files, state of the last generation
   * - ``get_schema``
     - read
     - JSON Schema of a feature, business object or workflow card, with ``x-audience`` per field; read
       it before writing a card (a feature's spec fields are described there)
   * - ``get_object``
     - read
     - A business object with its fields and types, and the features that read or write it
   * - ``find_duplicates``
     - read
     - Entries with the same or a similar name or id (check before creating one)
   * - ``impact_of_change``
     - read
     - What a change of a business object or feature affects: features, workflows, objects with fields
       of its type
   * - ``validate_plan``
     - read
     - Check proposed changes (``upsert`` / ``delete`` of features, objects, workflows, streams) against
       the catalog without writing; returns the errors the plan would introduce, and apart from them
       ``approval_gaps`` (entry, field, code, message, level): what a draft feature of the plan still lacks to
       be agreed; they never make ``ok`` false. With ``change``: as
       written into that change, against the planned model, and the answer has ``size``, the report of the
       sizes of the whole change as it would be stored (:ref:`size-limits`); it warns
       (``change_ticket_key``) for a touched feature whose tickets lack the key of the change — a warning,
       never an error (see :ref:`changes`). ``list_catalog`` and
       ``get_catalog_entry`` name the pending changes of an entry (``pendingChanges``)
   * - ``validate_catalog``
     - read
     - All validation problems of a project or component (see :ref:`validation`)
   * - ``check_tickets``
     - read
     - Check the ticket keys of a project in its issue tracker (:ref:`issue tracker settings <issue-tracker>`): ``unknown_ticket``, ``ticket_resolved``, or only
       ``tracker_unavailable`` with the reason. The answers of the tracker are kept for an hour (``refresh`` asks again); the token never leaves the app
   * - ``sync_code_preview`` / ``sync_schema_preview``
     - read
     - Match code (or the Prisma schema) with the catalog and show what a sync would do; writes nothing
   * - ``get_project``
     - read
     - Product context of a project: vision, goals, actors, glossary, tracker, languages and their
       translations (``i18n``), the design-check settings (``checks``: mode and overrides), the size limits
       (``limits``: the values in use, which are overridden, which are invalid; read only), components
   * - ``get_spec``
     - read
     - The generated spec: the agent manifest, one entry (``entry``: a file from the manifest), or the
       human Markdown (``human: true``, in ``language``: one of the project languages); see :doc:`spec`
   * - ``get_work_package``
     - read
     - The work of a change (``change``) or a feature (``feature``) as a complete brief: the description
       and tickets of the change; per entry only what is new, changed or removed (requirements,
       acceptance with ``verify``, decisions, constraints and open questions as whole items, other fields
       from → to, exact, with nested properties and the order of lists); what to update besides the code (``update``: the docs folder of the project and the
       languages whose translations to keep); the context it touches (business objects with fields, called
       features, code places with component paths, goals), the issues and the checklist of acceptance
       criteria with their ``verify`` commands. The package is always complete: nothing is cut, shortened or left
       out. When it is too large (a part above block of a limit, see :ref:`size-limits`), incomplete or a limit
       is invalid, or the feature is proposed by a live change that is no-go, the answer is an error with only the report
       and nothing of the plan; above warn the package
       carries ``size``, the report. It is JSON without indentation and ``bytes`` is the size of that text.
       Before it is returned, every entry is rebuilt from it and compared with the planned one; a difference
       is no-go (``package_incomplete``, with the entry and the field)
   * - ``apply_plan``
     - read-write
     - Write several changes at once (same input as ``validate_plan``). The plan is checked as a whole,
       so entries that reference each other are written together in any order; nothing is written if
       it adds errors, and after a failed write the files of that write are put back byte for byte, dates
       included (``implement_change`` does the same). Files that other people or tools changed meanwhile are
       never touched; a file of the write that someone changed after it was written is left as it is, and the
       answer names it and does not say "rolled back". Use it instead of many single writes. With
       ``change`` (an id, or id, name, description, tickets) the plan goes into that change instead of the
       entries — the way to plan new work on approved or implemented entries (see :ref:`changes`). With
       ``change`` the answer has ``size``, the same report as ``validate_plan`` and the stored change; a plan
       that makes the change no-go is written as a draft all the same. A touched feature whose tickets lack
       the key of the change is reported in ``warnings`` (``change_ticket_key``); the change is written all
       the same
   * - ``list_changes`` / ``get_change``
     - read
     - Planned changes with status, tickets, entries and issue counts / one change with the current and the
       proposed version of each entry and its issues
   * - ``set_change_lifecycle``
     - read-write
     - Approve a change (only what the product owner agreed), set it back to draft, or drop it
   * - ``implement_change``
     - read-write
     - Write an approved change into its entries and mark it implemented; an entry proposed as draft is
       written as approved and listed in ``approved`` of the answer, nothing is set to ``implemented`` (do it
       with ``update_catalog_entry`` once the code is verified); a draft, stale or conflicting change is refused
   * - ``record_usage``
     - read-write
     - Save the tokens a run reported for a change (``change``, ``role``, ``agent``, ``model``, ``run``, ``total``
       and the reported parts; ``features`` when the run worked on some features only); see :ref:`mcp-usage`
   * - ``get_usage``
     - read
     - The reported tokens summed by change (``usage: null`` is no data), ticket, role, model and feature
       (``exact`` and ``shared``); see :ref:`mcp-usage`
   * - ``get_feature_matrix``
     - read
     - The feature matrix (the Matrix page): bounded context, entity, actions with their features, and a summary
       (features per action, entities in several contexts). Features planned by a live change are included, marked
       ``new`` or ``removed`` with their change; ``context`` limits it to one bounded context
   * - ``list_translations``
     - read
     - The texts of a language that need a translation (``language``, ``state`` missing or stale, ``limit``,
       ``offset``): entry, field path ``i18n.<language>.<path>`` as ``apply_plan`` writes it, primary text, and
       the totals; see :ref:`spec-languages`
   * - ``get_acceptance``
     - read
     - The state of each acceptance criterion of a feature (``feature``) or of the whole project: accepted, failed,
       outdated or not accepted, with the latest result and the history; see :ref:`acceptance-results`
   * - ``record_acceptance``
     - read-write
     - Save the result of one acceptance criterion (``feature``, ``criterion``, ``way`` run, manual or external,
       ``outcome`` pass or fail, ``version``, optional ``evidence`` and ``note``) next to the catalog; a result that is
       refused names its field, the feature file is never changed; see :ref:`acceptance-results`
   * - ``capture_screens``
     - read-write
     - Run the screenshot commands of the project (``screenshots``) for the screens features declare, wait
       for the end and return the report (see :ref:`spec-screenshots`)
   * - ``create_component`` / ``update_component`` / ``delete_component``
     - read-write
     - Add a service or library (kind, name, ``path``, optional slug and catalog folder), change it (name,
       description, ``path``, ``codeBasePath``, ``dbSchemaPath``, ``openapi`` specs, ``openapiGenerate``
       command, ``dependsOn``, runtime events ``emits``; omitted fields stay, ``null`` clears) or remove it.
       The checks are those of the app (unique slug, paths inside the root, event names). The id, slug and
       catalog folder do not change on update. A component that still has catalog entries is not deleted:
       move or delete them with ``apply_plan`` first
   * - ``update_project``
     - read-write
     - Change name, description, vision, goals, actors, systems, glossary, tracker, ``languages``, the
       translations of the product context (``i18n``, see :ref:`spec-languages`), screenshots, spec and
       design-check settings (``checks``: ``mode`` advisory or strict, per-code ``overrides``). Omitted
       fields stay. Items of goals, actors, systems and glossary are changed one by one with ``upsert``
       (a known id is merge-patched, a new one added) and ``remove`` (ids; their translations go too); a
       list sent whole replaces the list. ``i18n`` is merged into the stored translations per language and
       item (``null`` removes a key)
   * - ``create_catalog_entry``
     - read-write
     - Create a feature, business object, workflow or stream (streams since PRODUCTCREATOR-43 go through the same save check). Rejected with the list of problems if
       it would add a validation error
   * - ``update_catalog_entry``
     - read-write
     - Change fields of an entry with a JSON merge patch (RFC 7386): objects such as ``i18n`` are merged
       key by key, ``null`` removes a key, lists (requirements, objects, steps) are replaced whole; the id
       cannot change; rejected like create. A translation is a patch of ``i18n`` (see
       :ref:`spec-languages`): only the keys sent change, the other translations stay
   * - ``sync_code_apply`` / ``sync_schema_apply``
     - read-write
     - Run the sync with the default actions. Code sync: links proposed features; creates features
       only for the candidates listed in ``create``; unlinks stale ones only with ``allow_unlink``.
       Schema sync: deletions are skipped unless the agent passes ``allow_delete``
   * - ``generate_openapi``
     - read-write
     - Run the *generate command* saved in the component settings (one component or all)

Write tools are not even listed for a read-only token. The server instructions an agent receives
when it connects say so and name the setting to change (Settings → MCP → scope).

.. _mcp-usage:

Token usage
-----------

Agents record the tokens of their runs with ``record_usage`` when their client reports them (PRODUCTCREATOR-64):
the change, the role (``planner``, ``implementer``, ``reviewer``, ``other``), the client (``agent``), the
``model``, the id of the ``run``, the ``total`` and, when reported, ``input``, ``output``, ``cache_read`` and
``cache_write``, the bytes sent to the agent (``sent_bytes``: the task and the files handed to it) and received
from it (``received_bytes``: its report), both whole numbers, 0 or more, and where the numbers come from (``source``: ``notification``, ``transcript``, ``hook``, ``api``
or ``manual``). A new record of the same change and run replaces the old one. A record with an unknown change, a
feature outside the change, a bad run id or a negative or fractional number is refused and names the field.
The records are kept next to the change, in ``usage/<change id>.yml`` of the catalog folder of its component; the
file is not part of the change (saving a record changes neither its lifecycle nor its approval), and the records
are not in the brief, the spec or the agent bundle. ``get_usage`` and the *Token spent* mode of the Graph page sum
them. When a client reports nothing, nothing is recorded and the change is shown as *no data*.

.. _mcp-skill:

The skill: how agents work
--------------------------

The server also gives agents the working method of Product Creator (PRODUCTCREATOR-61): configure from
``get_project`` (goals, languages, checks), plan through ``validate_plan`` / ``apply_plan`` (a change for
approved or implemented entries), wait for the product owner's approval (an agent never approves), hand the
work over with the brief of an implementer, build from ``get_work_package``, run every ``verify`` of its
checklist and report, accept the report, then ``implement_change``. It is served as the MCP
prompt ``product-creator`` and the resource ``product-creator://skill``; the server instructions summarise it and
point there. A read-only session gets the read-only variant.

The work has two roles (PRODUCTCREATOR-63):

- The **planner** talks to the product owner: it plans in the catalog, gets the approval, hands the work over
  with a brief, accepts the report and makes the detailed checks itself (breaking each new check of a requirement
  once, looking at visual work, rerunning the verifies it doubts) and implements the change.
  After each run of a sub-agent the planner records the tokens its client reported for it with ``record_usage``
  (role ``implementer`` or ``reviewer``, source ``notification`` when they come from the completion notification;
  ``sent_bytes`` the bytes of the cover letter and the brief, ``received_bytes`` the bytes of the report);
  when the client reports nothing, nothing is recorded (:ref:`mcp-usage`).
- The **implementer** is a fresh agent started with the brief. It works from the brief only, writes the code,
  the tests and the docs, runs the automatic checks (every ``verify`` of the checklist and the project checks) and
  reports their results. It never changes the plan or the catalog
  (no ``apply_plan``, ``update_catalog_entry``, ``set_change_lifecycle`` or ``implement_change``): a gap of the
  plan goes back to the planner, who changes the plan (the owner approves it again). The implementer role in the
  brief also carries the **token-economy rules** (PRODUCTCREATOR-77): batch independent tool calls (about 4–8 file
  reads and 3–5 writes per turn, target at most 35 turns), do not read files longer than 200 lines in full, keep
  command output compact, run targeted unit tests while iterating and the full type-check / lint / test suite once
  at the end, and skip live end-to-end checks when no live stack is running (recorded under *Not verified*).

The brief comes from one call: the MCP prompt ``implement`` with ``change`` (or ``feature``; ``project`` may be
left out when one project is open) returns one message with the implementer role, the report form, the work
(description, tickets, goals, the entries, the checklist, what to update besides the code) and the work package as
``get_work_package`` returns it. An unknown change is an error, and so is a no-go (:ref:`size-limits`): the
prompt has only the report of what is too large. The planner starts a sub-agent with this text
as it is, whenever its client can start one: working by this flow is your request to do so (PRODUCTCREATOR-52).
If the client lets it choose the model, it takes a cheaper model than its own that can still do the work,
otherwise the default model. One agent plays both roles only when its client cannot start sub-agents. The brief
itself says nothing about the model.

**The link check (PRODUCTCREATOR-66).** The planner sets ``links_check: auto`` on every feature and business
object of a plan where it can work, and keeps ``agent`` only where ``links_check_unavailable`` gives a reason or where the calls of the feature go
through IPC, MCP tool calls or events (the comparison does not follow them); the planner names the reason to the
owner (:ref:`links-check`). The implementer runs ``validate_catalog`` and reports the ``code_call_*`` and
``code_field_*`` problems of the entries of its change under *Gaps of the plan*. At acceptance the planner has
every entry of the change that is in ``agent`` reviewed with the MCP prompt ``check_links`` (``id``; ``kind``
``feature`` (default) or ``business_object``; ``project``). The prompt returns one message for a review agent: the
links of the entry (a feature: calls, objects, ``source_file``, ``code_refs``; an object: fields, tables,
``computedBy``) with the paths of its code, one question per link kind, and the answer form: one line per link
value, ``confirmed``, ``missing``, ``extra`` or ``unknown`` with the file and line that prove it, and what the code
does that no link names. For an entry in ``auto`` it says that the comparison covers the calls (or the fields) and
asks only about the other links; for an entry in ``agent`` where ``auto`` can work it says that ``auto`` can be
set. The review changes nothing in the catalog; the planner puts the confirmed differences into the plan. An
unknown id or kind is an error. The planner uses a sub-agent of a cheaper model for the review where its client
can start one.

**The proof that the brief was read.** An agent that gets a cut text builds the wrong thing without noticing, so
the brief proves its own size. Its first line states the size, the number of entries and criteria and a code
(``Brief proof: size=13971 entries=1 criteria=5 code=6192aea560569dd3``); its last line is
``End of the brief: code=`` and the same code. The size is the number of UTF-8 bytes of the brief as it is handed
over, with the line break at the end. The code is the first 16 characters
of the SHA-256 of the whole text with both codes set to zeros: any change of the text, also of the role and the
report form, changes it, and the same text always gives the same code. The implementer saves the brief to a file
and runs the short script that its role shows (``head``, ``wc -c``, ``grep -c``, ``shasum -a 256``, ``tail``): it
prints the first line, the same line made from the text it got, and the last line. If they differ, the implementer
stops and reports; it writes no code. A cut anywhere is found, also the line break at the very end, which the size
counts, and a part lost from the middle. The report starts with the line
that the script made; the planner takes no report without it or with other values. The script proves that the
file is complete, not that the implementer read it: the role also tells it to read all of the file to its last line
and to make sure the tool did not cut long lines (the package is one very long line: read it in pieces by bytes, or
formatted as JSON).

The report of the implementer has a fixed form: the proof line, then

1. **Checklist**: per acceptance criterion the entry, the id, the ``verify`` command that was run and PASS or FAIL;
   for a FAIL the last lines of its output;
2. **Project checks**: the result of each (typecheck, lint, tests with counts per package, docs);
3. **Not verified**: what could not be verified, and why;
4. **Gaps of the plan**: what was unclear, contradictory, missing or not checkable as written;
5. **Files changed**: one line per file.

The report is short on purpose: it has no full outputs, no broken checks and no list of what was looked at. Those
detailed checks are the planner's.

The planner part of the skill has the rules learned in real work, each at its step:

- *Plan*: ``validate_plan`` and ``apply_plan`` return ``approval_gaps`` apart from ``introduced``; the planner closes them
  before it shows the change to the owner, or names each gap it leaves and why.
- *Plan*: before adding or renaming a feature the planner compares its action and its split with similar entities in
  ``get_feature_matrix``. A difference is a question: the planner explains it to the owner or corrects the plan before
  the approval, and never adds a feature only to fill an empty cell.
- *Plan*: the texts of requirements, criteria and descriptions describe the product as it is, not how it changes:
  no transition wording (``was removed``, ``removed``, ``until``, ``former``, ``now``, «удалён», «раньше»,
  «бывший»). What a change removes simply stops being mentioned; history lives in git and the changelog.
- *Plan*: ``validate_plan`` and ``apply_plan`` with a ``change`` return the report ``size`` (:ref:`size-limits`).
  At *warn* the planner splits the work or tells the owner before the approval; at *no-go* it splits the plan, never
  hands the work over another way (a brief of its own, ``get_change``, files) and never edits the limits. Criteria
  name boundary examples, also where a rule must not apply; each new requirement is compared with the requirements
  of other features for the same screen, document or file; a new screen has its user path and the place of each step
  in the menu. Before the approval the planner tries the plan on a copy of the project (every check the plan adds or
  tightens, the checks that read the catalog, also with the change implemented) and puts the findings into the plan.
- *Approval*: the owner sees the findings, what could not be tried, the warnings and the user path of a new screen.
- *Hand over*: the message besides the brief is short (only what the package cannot know, such as how to reach the
  server, and the files with their sizes) and repeats none of the rules of the brief or the plan. Large work goes in stages, each accepted before the next. Known defects go to a new implementer (after
  two rejected reports, or in a later change) as added criteria with the full packages of their features and the
  state report; a defect that an existing criterion already covers is only named in the state report (a writable
  session only; criteria added to an approved change need a new approval).
- *Accept*: no report without the proof line; the planner breaks each new check of a requirement once, looks at
  visual work itself on real data of every variant and reruns the verifies it doubts. A failed existing criterion goes back to the same implementer, with no change of the
  plan; a missing or unsatisfiable requirement is a gap of the plan (the owner approves the changed plan). After two
  rejected reports of one implementer the planner stops it and asks it for a short state report, checks it (and
  writes it itself, saying so, if the implementer cannot answer) and continues with a new implementer.
- Every program that either role starts has a time limit; a script that uses MCP closes its session.

Without sub-agents one agent plays both roles in turn and still works from the brief while it builds.

For Claude Code or Cursor, write it as a skill file; it is generated with the app version, so regenerate it
after an update instead of editing it:

.. code-block:: bash

   product-creator skill --out .claude/skills/product-creator/SKILL.md

A repository that is not a project yet is connected with ``product-creator init`` (see :doc:`projects-and-services`);
the skill tells the agent so.

.. note::

   ``generate_openapi`` runs a shell command from the component settings (see :doc:`interfaces`), and
   code sync reads the code base of the component. Use a read-write token only with agents you trust.

Not available yet: the trace report and the ТЗ export (they do not exist in the app yet).

.. _mcp-remote-access:

Remote access (ChatGPT, servers)
--------------------------------

Agents that cannot reach ``127.0.0.1`` (ChatGPT developer-mode connectors, an agent on a server) connect
through the **Emperor MCP relay** on `ecooz.net <https://ecooz.net>`_. Product Creator opens one
outgoing connection to ``relay.emperor.ecooz.net``; the relay hands every request of a remote agent to
your app. Nothing is opened on your computer, and it works only while Product Creator **and** its MCP
server are running.

Devices, bot tokens, audit and revoke live in Emperor: open `ecooz.net <https://ecooz.net>`_, switch to
your **personal workspace**, then **Services → Product Creator**. Full Emperor-side steps (who sees the
screen, Connect device, tokens, rotate and revoke) are in
`Product Creator (remote access) <https://ecooz.net/support/docs/product-creator>`_.

#. On `ecooz.net <https://ecooz.net>`_ open your personal workspace → **Services → Product Creator**
   (see `Product Creator (remote access) <https://ecooz.net/support/docs/product-creator>`_).
#. **Connect device** — copy the device key ``rld_…`` (it is shown once).
#. In Product Creator → **Settings → Expose remotely**: paste the key and press **Save key**. The key
   is stored encrypted with the keychain of your operating system (macOS Keychain, Windows DPAPI,
   libsecret); if that is unavailable the key is not saved.
#. Tick **Expose remotely** and make sure **Run MCP server** is on. The status becomes *online* and the
   **Public URL** appears: ``https://relay.emperor.ecooz.net/d/<slug>/mcp``.
#. On the same Emperor screen create a **bot token** (``rly_…``) for that device with scope *READ* or
   *READ_WRITE* and give the remote agent the public URL plus ``Authorization: Bearer rly_…``.

The scope of a remote agent is the **stricter** of its bot token scope and the *scope* setting above:

.. list-table::
   :header-rows: 1

   * - Bot token
     - Local scope setting
     - Remote agent can
   * - READ
     - read-only or read-write
     - read only
   * - READ_WRITE
     - read-only
     - read only — write tools are neither listed nor callable (the agent is told so in the server
       instructions)
   * - READ_WRITE
     - read-write
     - read and write

If you want a remote agent to write, set the local scope to *read-write* as well. After you change the scope,
the next request gets the new tool list.

The app reports its local mode (*read_only* or *read_write*) to Emperor when it connects and again whenever you
change the scope, so Emperor can warn you when a READ_WRITE token belongs to a read-only device. This needs a
relay that understands the report; an older relay simply ignores it and the rule above still applies.

Remote agents see the same tools and the same projects, and every call appears in the action log with the bot
token id and the agent's User-Agent. Revoke a bot token or the whole device in Emperor to cut access;
**Rotate key** in Emperor needs the new key pasted here.

Status values: *connecting*, *online*, *reconnecting* (the app retries with a growing delay up to one
minute), *key rejected* (wrong key), *key revoked* (revoked or rotated in Emperor — paste a new key),
*replaced by another instance* (the same key is used by a second Product Creator).

Limits of the relay: 5 devices per user, 25 active bot tokens per device, 120 requests per minute per
token; bodies up to 4 MiB. If the app is closed, agents get ``503 device_offline``.

Action log
----------

Settings shows the latest agent calls of the session: time, caller, tool, result and the (shortened)
arguments. Every call is also appended to ``mcp-actions.log`` (one JSON object per line) in the app data
folder; the token and full cards are never written there.

Troubleshooting
---------------

* *Port is already in use* — pick another port in Settings.
* ``401`` — wrong or outdated token (it changes on **Regenerate**).
* *Project is not open in Product Creator* — open the folder in the app first (File → Open Project
  Folder…); the error lists the open projects.
* After you quit the app, agents get *connection refused* (remote agents: ``503 device_offline``) — the server lives only while the app runs.
* *Turn on "Run MCP server" first* — the relay forwards to the local server, which must be running.

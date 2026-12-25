Data model
==========

JSON Schemas: ``packages/core/schema``.

.. list-table::
   :header-rows: 1

   * - Entity
     - Schema
     - Id
   * - Feature (formerly *function card*)
     - ``feature.schema.json``
     - ``<context>.<entity>.<action>``
   * - Business object
     - ``business-object.schema.json``
     - ``[a-z0-9_.-]+``
   * - Workflow
     - ``workflow.schema.json``
     - ``workflow: <context>.<name>``
   * - Stream
     - ``stream.schema.json``
     - ``stream: <name>``
   * - Project (desktop)
     - ``product-creator.yml`` (``version: 2``)
     - UUID
   * - Service / library (desktop)
     - ``service.pc.yml`` / ``library.pc.yml``
     - UUID
   * - Project (web config, deprecated)
     - ``project.schema.json``
     - 5 chars
   * - App (web config, deprecated)
     - ``app.schema.json``
     - ``<projectId>-<suffix>``

Spec fields of a feature (PRODUCTCREATOR-32, see :ref:`feature-spec`): ``actors``, ``requirements``
(``R<n>``, ``text``, ``priority``), ``acceptance`` (``A<n>``, ``covers``, ``given``/``when``/``then``
or ``text``, ``verify``), ``constraints`` (``C<n>``, ``kind``, ``text``), ``decisions`` (``D<n>``,
``decision``, ``reason``, ``date``, ``status``, ``supersedes``), ``open_questions`` (``Q<n>``, ``question``,
``owner``); ``requirements`` also have ``refines`` and ``covers`` takes ``<featureId>#R<n>`` (PRODUCTCREATOR-41, see
:ref:`spec-refs`). Types: ``FeatureRequirement`` … ``FeatureQuestion`` and ``FEATURE_SPEC_LISTS`` in
``types.ts``. Schema fields carry ``x-audience: human | agent | both``; the shared Ajv instance
(``validation/schemas.ts``) registers it as an annotation keyword.

The catalog repositories (``repository/configs.ts``, ``keepAllFields``) keep fields without a row
column in an ``extra`` JSON column, so reading a card and saving it back never drops a field (features,
workflows, streams, business objects). YAML is read with the core schema: ``2026-11-28`` stays a string.

PRODUCTCREATOR-33 added ``code_refs`` and ``tickets`` to features, ``lifecycle`` (required),
``description`` and ``tickets`` to workflows, ``tickets`` to business objects, and the product context
in ``product-creator.yml`` (``ProductContext`` in ``project/model.ts``: ``vision``, ``goals``,
``actors``, ``glossary``, ``tracker``; ``readProductContext`` / ``assertProductContext`` /
``issueLink``).

PRODUCTCREATOR-39: business objects have ``kind`` (``entity`` default | ``value`` | ``computed``,
``BUSINESS_OBJECT_KINDS`` / ``kindOf`` in ``types.ts``) and ``computedBy`` (feature ids, ``unknown_feature``
when missing). Value objects are referenced by field types (``referencedType`` / ``typeKey`` resolve them like
any object). ``impactOf`` links computed objects and their features (``via: computedBy``);
``matchPrismaToBusinessObjects`` only considers entities.

PRODUCTCREATOR-34: design checks live in ``validation/design.ts`` (``designIssues``, ``DESIGN_CHECKS`` with
the intended severity of each code). They run inside ``validateModel`` when the model has a ``context``
(``DesignContext``: projects, OpenAPI operations, file existence), which ``storage.modelSnapshot()`` fills;
issues carry ``check: 'design'`` and ``intended``. Severity: ``checks.overrides[code]`` →
``checks.mode === 'strict'`` ? intended : one level down; drafts are capped at warning. The completeness codes
(``APPROVAL_GAP_CODES``: description, requirements, covered requirements, open questions, ``verify``) are also reported
for a draft feature, with ``approval_gap`` = the level they will have when agreed (PRODUCTCREATOR-53). ``Severity`` has
``info``; only ``error`` blocks (save guard, ``validate_plan``, lint exit code). Streams are a full entry kind
(``EntityKind``, PRODUCTCREATOR-43): in the snapshot, plans, the save guard, duplicates, translations and
the design checks (stage features/workflows/performers, events with external ``systems`` of the product
context). An upsert in a plan replaces the entry with the same
id wherever it is, so an upsert into another component moves it.

``POST /api/apply-plan`` (``http/routes/apply-plan``) takes the ``changes`` of ``/api/validate-plan``
(parsed by ``parsePlanChanges``), checks the whole plan once with ``planIssues``, writes every change
through ``storage.saveEntry`` / ``deleteEntry`` and rolls the written ones back if a write fails.

Trace fields of a feature: ``source_file`` (implementation), ``calls`` (features it uses),
``apis`` (exposed endpoints), ``emits``/``consumes`` (events), ``objects`` (``[{id, access: read|write}]``,
business objects it uses). ``source_file`` and ``code_refs[].file`` resolve against the ``codeBasePath`` of
their component (else its ``path``) and may leave it with ``../``, never the project root; the design
checks and code sync resolve them with ``resolveCodeLink`` (``packages/core/src/codePath.ts``), which
rejects POSIX and Windows absolute paths on every OS. Planned: ``interfaces.implements`` /
``interfaces.calls`` (operation references, see :doc:`openapi-sync-design`).

PRODUCTCREATOR-66: ``links_check`` (``LinksCheck``: ``agent`` default | ``auto``, ``LINKS_CHECKS`` in ``types.ts``) is a field of
features and business objects (both schemas, not written when ``agent``). The comparison of an entry in ``auto`` with
the code is ``validation/codeLinks.ts``: ``linkReasons`` (``links_check_unavailable`` reasons that need no parsing,
run by ``designIssues``, so the save guard sees them) and ``codeLinkIssues`` (``code_call_missing`` /
``code_call_extra`` / ``code_field_missing`` / ``code_field_extra``, reported through ``designReporter`` so that
``checks`` applies). ``code_owner_outside_component`` (a ``code_refs`` entry with a symbol in another component than the feature) needs no parsing either: ``designIssues`` reports it in every link check mode. ``validation/withCode.ts`` ``validateWithCode`` = ``validateModel`` + ``codeLinkIssues``: used by
``GET /api/validation`` (and so ``validate_catalog``) and ``product-creator lint``; ``validateModel``, plans, saves
and specs never parse code. Code is read with the TypeScript parser (calls of the top-level functions, classes and constants (the whole initializer) of a
file, imports, re-exports, and the paths ``/api/...`` given to calls, which are matched to ``routes/<pattern>/route.ts`` files and followed into the handler of the method: ``httpCallsOf`` and ``matchRoutes`` of ``codeLinks.ts``, the feature ``validation.code_links.follow_http``; a template whose placeholder follows the last segment directly is cut there, and ``fetch(f())`` takes the paths returned by ``f``, a top-level or local function of no feature); modules are resolved with ``ts.resolveModuleName`` and the nearest ``tsconfig.json``; a
call resolves to the file and the exported name, then to the feature that owns it (a ``code_refs`` symbol, or the
``source_file`` no other feature has), else it is followed into the function. Parsed files are cached by the hash
of their content (``codeLinkStats.parsed`` counts parses). Prisma models are read by a light reader of names
(``prismaModels``). ``scripts/lint-timing.mjs`` measures the cost on a copy of the repository (limit 3 s).

Types: ``Feature`` and ``FeatureObjectRef`` in ``packages/core/src/types.ts``; ``FunctionCard`` is a
deprecated alias. Files live in ``features/`` of a catalog; ``functions/`` is still read (see
``packages/core/src/catalog/migrate.ts``).

Model validation
----------------

``packages/core/src/validation`` checks the whole model, beyond the per-file JSON Schema:

* ``model.ts`` — ``validateModel(snapshot)`` returns issues
  ``{severity, code, kind, id, field, message, file, component, project}``: schema (Ajv, ``allErrors``),
  ``id_pattern``, ``id_mismatch``, ``duplicate_id`` (two files of one project: from ``BaseRepository.getDuplicateSources()``,
  repositories created with ``trackSources``; the same id defined by two different projects: one warning per
  project, each with the ``component`` of that project, PRODUCTCREATOR-83), ``duplicate_name``,
  ``unknown_feature`` (steps,
  compensations, ``calls``), ``unknown_object`` (``objects``), ``unknown_type`` (BO field types: the
  ``SCALARS`` list of generic, SQL and Prisma types, with parameters, ``?``/``[]`` and ``enum<…>``, or
  a business object id/name), ``compensation_not_in_steps``, ``duplicate_item_id`` and ``unknown_requirement`` (spec lists of a
  feature), ``unknown_spec_ref`` and ``superseded_not_marked`` (``specRefs.ts``: references to items of other features). Schema messages summarise ``anyOf`` and quote the field description for patterns. Streams:
  ``unknown_workflow`` / ``unknown_feature`` of stages, ``duplicate_id`` of stage and KPI ids.

  References resolve within the entry's own project (PRODUCTCREATOR-83): the store keys every catalog entry
  by its project and id (``BaseRepository``, row key ``<projectId>|<id>``), the reference sets of
  ``validateModel`` are per project, and a lookup by id without a project finds an id that exactly one project
  defines. A reference to an entry that only another project defines is an unknown-reference error; entries
  without a project of their own (planned entries) resolve in the project of their component.
* ``plan.ts`` — ``applyPlan`` (upsert/delete on a copy of the snapshot), ``planIssues`` →
  ``{ok, introduced, existing, approval_gaps, spec_refs?}`` (``spec_refs``: referred items that the plan removes or edits, with the items that refer to them; issues with ``approval_gap`` are reported only in ``approval_gaps``, never in ``introduced`` or ``existing``), ``impactOf(kind, id)`` (a feature also has ``spec_refs`` per item), ``findDuplicates``.
* ``guard.ts`` — ``rejectInvalidSave`` used by the save routes: 400 with ``issues`` if the save
  introduces an error.

``storage.modelSnapshot()`` gives the input; the CLI ``lint`` and MCP ``validate_*`` use the same code.

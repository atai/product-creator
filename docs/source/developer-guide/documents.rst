Documents and spec delivery
===========================

Implementation notes of PRODUCTCREATOR-19 and PRODUCTCREATOR-38 (the user view is :doc:`../user-guide/documents` and
:doc:`../user-guide/spec`).

Pipeline
--------

.. code-block:: text

   catalog + product-creator.yml ──► selectScope (spec/scope.ts) ──► buildSpec (spec/build.ts) ──► SpecModel
   product-creator.documents.yml ─► readDocuments (project/documents.ts)
   SpecModel + document settings ─► resolveDocument (spec/document/profiles.ts) ─► ResolvedDocument
   ResolvedDocument ──► composeDocument (spec/document/blocks.ts) ──► blocks ──► Markdown (spec/document/markdown.ts)
                    └─► checkDocument (spec/document/check.ts)                └─► print layout (not in this build)
   SpecModel ──► buildParts (diagram/parts.ts) ──► numbered diagram parts

* ``spec/human.ts`` composes the spec for people as **universal blocks** (``spec/document/types.ts``) and
  ``spec/document/markdown.ts`` renders them; the Markdown of a fixture is byte-identical to the output before the blocks
  (``test/fixtures/baseline``, made with ``LC_ALL=en_US.UTF-8``; ``documentMarkdown`` and ``specScope`` compare it).
* A block holds data and placement rules (``flow``, ``wide``, ``auto``; ``keep``), never HTML, colours or coordinates
  (``spec/document/schema.ts`` checks that). Text is inline Markdown; renderers show HTML as text.
* Anchors are stable ids (``featureId#R1``); the content fingerprint hashes the blocks, the page and diagram settings, the parties, the brand and the logo bytes.

Sort order
----------

Everything that is written or compared is sorted with ``compareEn`` (``utils/sort.ts``, ``Intl.Collator('en')``), never
with ``localeCompare`` without a locale: it followed the system language and gave different files per computer.

Scopes
------

``selectScope`` gives the selected entries, their context (objects with value objects at any depth, whole workflows and streams
with outside parts named), the features outside that are called or call, and errors and warnings. ``generateSpec(project, model,
{ scope })`` builds a spec of it; ``writeSpec`` writes it to ``scopes/<id>`` or ``scopes/_<name>`` and touches nothing else.
``/api/spec`` and MCP ``get_spec`` take ``scope`` or the filters. Saved scopes are in ``spec.scopes`` and survive edits of the other
spec settings; ``assertScopeUnused`` refuses to delete one that a document uses.

Freshness
---------

``spec/freshness.ts`` (``checkSpec``) compares what ``generateSpec`` gives, for the whole project, every saved scope and every filter folder (by the
scope in its manifest), with the output folder. ``product-creator spec --check`` and ``pnpm spec:check`` use it; ``ci.yml`` runs it after
``catalog:lint``. ``test/specFreshness.test.ts`` runs the generator in processes with ``LC_ALL=en_US.UTF-8`` and ``cs_CZ.UTF-8`` on two clones.

Documents
---------

``project/documents.ts`` reads, checks and saves the documents file (atomic write; a broken file is never overwritten; messages name fields, never values).
The route ``/api/documents`` is used by the app only and is not an MCP tool. ``resolveDocument`` builds the entry set of a profile: ``contract`` applies the approved
changes (of the tickets of the scope, if it has any), keeps approved and implemented entries and the new entries of applied changes, and computes the subject of the work
per item (``new``, ``changed``, ``in_place``, removed). Diagram parts (``diagram/parts.ts``) are numbered overviews, streams, workflows and scopes after all splits.

Print layout and PDF (stage 1)
------------------------------

* ``apps/desktop/src/renderer/print.html`` is its own renderer entry (``src/renderer/src/print/main.ts``): a window that is **sandboxed, has no Node** and whose session
  **blocks every network request** (``main/documentPrint.ts``). Its preload (``preload/print.ts``) gives it the job and takes the result, nothing else. Fonts (Noto Sans and Noto Serif,
  Latin and Cyrillic, ``resources/fonts`` with their OFL licences) are inlined into the page as data URLs; images are data URLs read by the host.
* ``spec/document/job.ts`` (``buildPrintJob``) makes the job from a snapshot: blocks, numbered diagram parts, issues, the watermark flag. The window measures each part with Mermaid
  in TB and LR (``print/mermaidSource.ts``), places it with ``print/diagrams.ts`` (the pure placement function), splits again what does not fit (``splitFurther`` of ``diagram/parts.ts``) until it fits or cannot be split,
  shares sheets, builds the pages (``print/layout.ts``, ``print/print.css``; one ``@page`` per sheet size) and reports when Chromium can print.
* ``renderDocument`` (``documentPrint.ts``) prints with ``printToPDF`` (CSS page sizes, tagged PDF, outline), reads the named destinations of the PDF with ``pdfjs-dist`` and prints again with the page
  numbers (at most three passes; ``page_numbers_unstable`` otherwise). A layout blocker (``diagram_broken``) gives the watermark in another pass. Its ``RenderControl`` (progress, stopped) is what
  ``DocumentExporter`` (``documentExport.ts``) passes in; **stage 2** adds the buttons, the HTML writer, ``by_size`` and the preview on top of it.
* The smoke checks (``scripts/smoke-document.mjs``) run the built app with ``PC_SMOKE_DOCUMENT``, read the PDFs with ``scripts/pdfInspect.mjs`` (page sizes, text with positions, links, destinations, images) and each of them
  can fail.
* ``print/diagrams.ts`` is tested at its limits (``documentDiagrams``); ``main/documentExport.ts`` has the file names and the atomic, cancellable, one-at-a-time export (``documentExport`` tests).

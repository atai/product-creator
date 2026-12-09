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
                    └─► checkDocument (spec/document/check.ts)                └─► print layout (print window) ──► PDF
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
per item (``new``, ``changed``, ``in_place``, removed). Diagram parts (``diagram/parts.ts``) are numbered overviews, streams, workflows and scopes after all splits. A feature node of a detail part has ``link: 'description'``: the print window links it to the feature's heading in the text and leaves it without a link when the document has no such heading (a dashed node keeps the number of its own diagram, an outside node keeps ``outside``).

Print layout and PDF
--------------------

* ``apps/desktop/src/renderer/print.html`` is its own renderer entry (``src/renderer/src/print/main.ts``): a window that is **sandboxed, has no Node** and whose session
  **blocks every network request** (``main/documentPrint.ts``). Its preload (``preload/print.ts``) gives it the job and takes the result, nothing else. Fonts (Noto Sans and Noto Serif,
  Latin and Cyrillic, ``resources/fonts`` with their OFL licences) are inlined into the page as data URLs; images are data URLs read by the host.
* ``spec/document/job.ts`` (``buildPrintJob``) makes the job from a snapshot: blocks, numbered diagram parts, issues, the watermark flag. The window measures each part with Mermaid
  in TB and LR (``print/mermaidSource.ts``), places it with ``print/diagrams.ts`` (the pure placement function), splits again what does not fit (``splitFurther`` of ``diagram/parts.ts``) until it fits or cannot be split,
  shares sheets, builds the pages (``print/layout.ts``, ``print/print.css``; one ``@page`` per sheet size) and reports when Chromium can print.
* ``renderDocument`` (``documentPrint.ts``) prints with ``printToPDF`` (CSS page sizes, tagged PDF, outline), reads the named destinations of the PDF with ``pdfjs-dist`` and prints again with the page
  numbers (at most three passes; ``page_numbers_unstable`` otherwise). A layout blocker (``diagram_broken``) gives the watermark in another pass. Its ``RenderControl`` (progress, stopped) is what
  ``DocumentExporter`` (``documentExport.ts``) passes in; ``main/documents.ts`` puts the preview and the export of the app on top of it (below).
* One PDF per page size (``files: by_size``, PRODUCTCREATOR-69): the layout takes apart every link whose target is on a page of another size (``unlinkOtherFiles`` in ``print/layout.ts``): the ``href`` goes,
  the page number of the whole document is added as text where the line has none, and the target stays the target of an empty link in ``.dest-keepers``, because Chromium writes named destinations only for
  the links that are in the page and the next pass still reads the numbers from them. After the last pass ``printPass`` groups the pages by size (``main/pageGroups.ts``) and prints each group again with
  ``printToPDF`` ``pageRanges``: ``counter(page)`` and ``counter(pages)`` are those of the whole document, so every file keeps the numbers. ``documents.ts`` names the files (``sizedPath``) and gives them to
  the exporter, whose ``writeFilesAtomically`` writes every file to a temporary file, then renames all, and puts the earlier files back when one fails. The preview does not split (``split`` of ``RenderRequest``).
* One HTML file (``format: 'html'``): one pass without page numbers whatever ``files`` says; the page then makes itself the file (``window.pcHtml`` of ``print/htmlExport.ts``): the styles
  (``print.css`` is imported as text, ``?inline``, so that it is in the page and not a file), fonts and images as data URLs, the SVG of the diagrams inline; scripts, links, handlers and every
  address outside the file are dropped, and the page has a policy (``default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'``). The ``@page`` rules are in the styles,
  so printing it gives the page sizes of the PDF. ``checkDocument`` has no warning about ``files: by_size``.
* The smoke checks (``scripts/smoke-document.mjs``) run the built app with ``PC_SMOKE_DOCUMENT``, read the PDFs with ``scripts/pdfInspect.mjs`` (page sizes, text with positions, links, destinations, images) and each of them
  can fail. ``pdfInspect.mjs`` also reads the exact lines of boxes and tables from the PDF (thin rectangles in the border colour) and ``borderFindings`` checks them (a line must be there once, on
  all four sides, also at a break: a missing line, a double line and a cut side are found; images are skipped by their place; ``pdfInspect.test.mjs`` tests it with made-up lines). Modes: ``scope``, ``settings``, ``watermark`` (a matrix of ru and en contracts with real blockers, every kind of sheet, checked in the PDF text and in rendered pixels, plus a small
  fully translated ru contract in a project of its own whose real check has no blocker), ``flow`` (a stress document in 1 and 2 columns, A4 and Letter; headings, labels, status lines, table groups, signatures at every place of a page),
  ``real`` (this repository in ru, three profiles, fictional parties), ``diagrams``, ``sheets``, ``media``, ``pages``, and the checks of the app: ``pdf`` (the three profiles: page sizes, selectable text, links, outline, tags; ``files: one`` is one PDF, no warning about ``files: by_size``), ``by-size`` (one PDF per size, the numbers of the whole document in each, numbers as text for links to another file, the all-or-nothing replacement), ``html`` (offline, no request, no script, contents without numbers, the page sizes of the PDF), ``failures``, ``print-settings`` and ``preview`` (below). The print window reports its own findings (``LayoutFindings`` in
  ``shared/print.ts``: what must stay together, tables with their place and words per line, broken words, borders, marks) next to the PDF; a smoke run always ends by itself, also on an error.
* Pipes of Markdown tables are marked in the blocks with a noncharacter (``spec/document/escape.ts``): the Markdown renderer turns the mark into the backslash, the print blocks drop it, so the
  Markdown stays byte-identical and an author's backslash stays. Names that are put into links or bold text carry a second mark before characters that Markdown reads
  (``[ ] ( ) * ` ~``): the Markdown renderer drops it, the print layout (``inline`` in ``print/layout.ts``) shows the marked character as text. This holds for the names of entries
  (``named`` in ``blocks.ts`` and ``human.ts``), not for the free texts of authors; a mark that an author wrote comes as two marks in a row and is shown as it is. In the layout a heading, a label
  and the lines under them form one box with a text that follows them. Before a list or a table of more than eight rows the box holds only the chain and asks (``break-after: avoid``) to stay
  with what follows, so a list and a table are never cut into two (one numbering, one header; the header repeats where the table goes on). Before the signatures a list gives its last item to the
  box of the signatures (it keeps the numbers and the step of the list), and a table gets the signatures as its last row. Tables use separate borders so that the last row of a page keeps its
  bottom line; only the first row draws a top line, and a row taller than a page draws its lines on every page (``box-decoration-break: clone``). ``tableStarts`` in ``smoke-document.mjs``
  checks the header of every part of a table in every column of every page.
* Chromium repeats the header of a table that goes on in another column or page only when the header is at most about a quarter of the height of the column where the table starts. A section of
  columns (one column too) that starts low on a page has short columns there, so ``keepTableHeaders`` (``print/layout.ts``, called from ``print/main.ts`` after the fonts are ready) puts an empty
  box (``.header-room``) before such a section. It is 4.4 times as high as the real header (a header of several lines too) plus the padding of the section, and has an equal negative bottom
  margin: where the room is enough it takes nothing, otherwise it goes to the next page and the section with it. Only tables near the start of the section count (their place is measured in one
  column as wide as a column of the section): a table that starts further in starts after the first break, in a full column. Wide tables are not in columns and have the height of a page,
  so they need no box (tried on a minimal page: the header is repeated at every room). The ``flow`` check has tables of 16 rows after a wide table at many heights of a page, with a header of
  one line and one of several lines.
* ``print/diagrams.ts`` is tested at its limits (``documentDiagrams``); ``main/documentExport.ts`` has the file names and the atomic, cancellable, one-at-a-time export (``documentExport`` tests).

The Documents page and the export (PRODUCTCREATOR-19, documents-ui)
-------------------------------------------------------------------

* One menu entry: ``/doc`` (``nav.doc``, *Documents* / «Документы»); the old ``/documents`` only redirects to ``/doc?tab=settings``. ``pages/doc.tsx`` has the tabs (``?tab=spec|d:<id>|settings``,
  the default is the spec, and the tab is not part of the saved screen state, so ``/doc`` always opens the spec): the spec (``SpecTab``), a ``DocumentPreview`` per document
  (``components/DocumentPreview.tsx``) and the settings (``pages/documents.tsx``, now a component of the tab). The documents of the tabs come from ``GET /api/documents``.
* ``main/documents.ts`` has the IPC of the page (``window.pc.documents.preview|last|export|cancel`` and ``onDocumentProgress``, types in ``shared/documents.ts``). Both the preview and the export read a
  **snapshot** when they start (``readProject``, a clone of the catalog model, the settings of the document) and call ``renderDocument``; each runs in its own ``DocumentExporter``, so one preview
  and one export run at a time, each can be cancelled, and each stops after two minutes without progress. The export asks for the file with the save dialog (the name from ``exportFileName``) and
  writes it with ``writeFilesAtomically``. The print window polls ``control.stopped``, so a cancel or a timeout closes it at once.
* The page shows the PDF with ``pdfjs-dist`` in the page itself (the content security policy of the app loads no worker file: the worker module is imported and set as ``globalThis.pdfjsWorker``);
  a page is drawn when it comes near the screen. The main process keeps the last good preview of every document and counts the successful writes of the app (``noteDocumentsChanged``: every
  non-GET call of ``handleApi`` and every ``notifyWorkspaceChanged``); the window reloads itself when the projects change, so a tab asks ``documents.last`` when it opens and shows it
  as out of date when the count has moved. A failed rebuild returns an error and leaves the kept preview alone.
* Smoke runs (only with ``PC_SMOKE_TEST``): ``PC_SMOKE_EXPORT_PATH`` is the chosen file (a dialog cannot be driven), ``PC_SMOKE_EXPORT_TIMEOUT_MS`` shortens the two minutes, and
  ``PC_SMOKE_EXPORT_FAULT`` is ``slow`` (wait ``PC_SMOKE_EXPORT_SLOW_MS`` before the print), ``hang`` (no progress until stopped) or ``crash`` (the print window crashes) or ``write-second`` (the second file of an export cannot be written). The smoke report of the app
  also has ``windows``, the number of windows left at the end (one: no print window stays).

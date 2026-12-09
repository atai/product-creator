Documents: profiles, parties and brands
=======================================

.. note::

   The menu has one entry, **Presentation → Documents** (in Russian «Документы»). Its page has tabs: **Spec** (the Markdown spec, the default
   tab), a tab for each document of the project and **Settings**. A document tab shows its pages as they will be printed and has the buttons
   **Export PDF** and **Export HTML**. The app exports a document as **one PDF**, as **one PDF per page size** (``files: by_size``) or as
   **one HTML file**.

A document is made from the same model as the spec: a **profile** (what it says), the **parties** and a
**brand** (how it looks), optionally a **scope** (a part of the product) and own texts.

Settings
--------

Documents, parties and brands are kept in ``product-creator.documents.yml`` next to ``product-creator.yml``.
Parties and signatories are personal data, so the file is separate: add it to ``.gitignore`` to keep it out of git.
It is not in the agent bundle, in the answers of MCP tools, in the action log or in error reports. Without
the file the project has three built-in documents: ``review`` (the default), ``contract`` and ``overview``.
A file with errors is reported with the field and never overwritten.

.. code-block:: yaml

   version: 1
   parties:
     - id: acme
       name: Acme Ltd
       details: [{ label: Tax ID, value: "123" }]
       signatory: { name: Ann Lee, position: Director, basis: Charter }
   brands:
     - { id: plain, accent: "#224488", font: serif, footer: Confidential }
   documents:
     - id: contract-1
       name: Contract 1
       profile: contract
       language: en
       scope: release-1
       parties: [{ party: acme, role: customer }]

A party has no role of its own: each document gives its parties the role ``customer``, ``contractor`` or ``other``
(several per role, with an optional own label). Names, details, positions, footers and own texts are translatable
with the same stale-translation marks as the catalog. A logo is a PNG, JPEG or SVG file of up to 2 MB inside the
project, also after links are resolved. A party or brand that a document uses cannot be deleted.

Profiles
--------

``review``
   Work it out together: A4 landscape, two columns, everything people discuss (drafts, pending changes, problems).
``contract``
   Agree and sign: A4 portrait, one column. The agreed state: approved and implemented entries with the approved changes applied
   (for a scope with tickets only the changes of those tickets). **The subject of the work** lists what is new or changed and, with
   their text, what is removed; everything else is marked *in place*. Acceptance applies to the subject.
``overview``
   Decide whether to go: grouped by goals, one paragraph per feature, no requirements and no ids in the text.

A document changes the page, the diagram settings and the optional sections of its profile; the required sections of
``contract`` (parties, document control, requirements, acceptance, signatures) cannot be switched off.

Is it ready?
------------

The check lists **blockers** (for every profile: errors of the model, broken settings, a missing logo, an empty scope; for a contract also
a missing customer, contractor, number, version or date, a party without details or signatory, open questions, a feature
without acceptance criteria in its agreed version (new, changed or in place), stale or conflicting changes, untranslated texts, and entries that need something only in a draft or in an
approved change that is not applied) and **warnings** (draft entries left out, other approved changes, an empty subject). Every issue names its place and
how to fix it. A document with blockers is not refused: every page, the cover and the sheets of diagrams too, carries the watermark "Draft" once, whole,
in the middle of the page and scaled to its size; text and diagrams stay readable. A document without blockers has neither the mark nor an issue.

How the pages are laid out
~~~~~~~~~~~~~~~~~~~~~~~~~~

* A heading or a label (such as "Acceptance criteria"), with the lines right under it (status, tickets, links to diagrams), always stays with the start of its content
  and never ends a column or a page; the first lines of neighbouring columns start at the same height.
* A table is as wide as the full text when it has four or more columns, a very long word, or words that do not fit a column. Tables with only headings between them
  are all wide when one of them is. Every column is at least as wide as its longest word; a word breaks only when it cannot fit at all. Borders are never cut.
* In a contract the acceptance criteria are grouped under the name and id of their feature. The signatures are never split and keep at least the last paragraph,
  list item or table row before them. A number in the contents is the number of its heading (signatures and diagrams have none).
* Texts are printed as people wrote them (``enum<draft|approved>``, never ``draft\|approved``), kinds of constraints in the language of the document, and a feature that
  is told under another goal is one link with its name. An inline diagram stands after the text it belongs to, never between a heading and its text.

The Documents page
------------------

**Presentation → Documents** opens the page with the tabs.

**Spec** is the Markdown spec of the project (the same text that ``product-creator spec`` writes), with its scope, screenshots and the button to write the files.

**A document tab** (one per document of the project; a project without the documents file has the three built-in ones) builds the document with the same
print window as the export and shows:

* its **pages**, as they will be in the PDF, with the number and the size of each page;
* whether it is **ready**, and its **issues** (blockers first, each with its place and how to fix it);
* its **sheets** of diagrams per size, and the diagrams that were split or are too small;
* the button **Export PDF**: you choose the file (its suggested name is made of the document, number, version and language, with ``draft`` when the document is not ready),
  the app shows the progress, and the PDF is written to a temporary file next to it and then renamed, so a failed or cancelled export leaves the earlier file as it was.
  A document with ``files: by_size`` and pages of more than one size (the text and the sheets of diagrams) gives one PDF per page size: you choose one name,
  say ``Contract-en.pdf``, and the app writes ``Contract-en-A4.pdf``, ``Contract-en-A2.pdf`` and so on (``-draft`` stays last). Every file keeps the page numbers of the
  whole document (the footer says ``Page 18 of 23`` in each), and a link to a page that is in another file is not a link there: it shows the number of that page as text
  (the contents, the list of diagrams and the references under a heading already do). The files replace the earlier ones only when all of them are ready: if one cannot be
  written, the earlier files are as they were and no temporary file is left.
* the button **Export HTML**: one file that works offline. Styles, fonts, images and drawn diagrams are in it, it has no scripts and loads nothing from outside, and
  its contents has links to the sections and no page numbers. Printed from a browser it has the page sizes of the PDF.
  One export runs at a time; **Cancel** stops it, and an export without progress for two minutes stops with a message. The export works on the catalog and the settings
  as they were when it started: later edits are not in the file.

The first time a tab is opened its preview is built (a large document takes a while); after that the tab shows the last preview. When the catalog or the settings
change, the preview says it is **out of date** and is rebuilt with **Rebuild**. If a rebuild fails, the last preview stays, marked as old, with the error.

**Settings** edits ``product-creator.documents.yml``: parties (name, details, signatory, logo), brands, and documents with the role of each party in
each document (several per role, with an own label), own texts, page and diagram print settings (the sheet of overviews and of details, the largest automatic sheet,
the orientation of sheets), optional sections and translations. A refusal is shown with the field and the reason, and the file stays as it was. The diagram settings
are saved with the document and are used by the preview and the PDF.

Print layout
------------

Text is set in one or two columns; wide blocks (tables of four or more columns, wide screens, diagrams in the text) stand at full width between sections.
A table repeats its header on every page and a heading never ends a column or a page. Ids break only after ``.`` ``_`` ``/`` and ``-``. Diagrams are on
appendix sheets from A4 to A1 (Letter to ANSI D for Letter documents), chosen automatically (the smallest sheet where the text is at least 10 pt on an overview
and 6 pt on a detail, never above 12 pt) or fixed in the document; neighbouring diagrams share a sheet when each stays whole. With ``place: inline`` a detail
diagram stays in the text when it is readable there. Contents and links show the pages of the final PDF; when the numbers do not settle in three passes they are left out
with the warning ``page_numbers_unstable``. The fonts shipped with the app are Noto Sans and Noto Serif (Latin and Cyrillic, SIL Open Font License); other scripts use a system font with the warning ``font_fallback``.
A pale accent colour is darkened for text to a contrast of 4.5:1.

Diagrams
--------

A document gets an overview by scopes or goals and detail diagrams of its streams, workflows and scopes, each split at 30 nodes or 40 arrows.
Features on the overview show the numbers of the diagrams that cover them and link to the first. Features on a detail diagram link to their description in the text of the document (a feature the document does not describe has no link).

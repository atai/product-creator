Launching from a project folder
===============================

Product Creator is started *from the folder of the project* you want to document:

.. code-block:: bash

   cd ~/git/emperor-web-ui
   product-creator                      # opens the current folder

   product-creator ~/git/repo-a ~/git/repo-b   # opens several projects at once

Without the global launcher (from the Product Creator repository):

.. code-block:: bash

   # development mode (hot reload of the UI)
   pnpm desktop -- --project ~/git/emperor-web-ui

   # built app
   pnpm desktop:build
   pnpm --filter desktop start -- --project ~/git/emperor-web-ui

``--project <folder>`` can be repeated. In development, when no folder is given and the workspace is
empty, the folder where the command was run is used (``INIT_CWD`` for pnpm scripts; the ``PC_PROJECT``
environment variable is also supported). The installed app accepts folders as plain arguments and
otherwise starts with the remembered workspace.

The first open of a folder imports its services and libraries once and writes
``product-creator.yml`` and ``*.pc.yml`` files into it (see :doc:`projects-and-services`).

Several projects at once (workspace)
------------------------------------

Opened folders form the **workspace**. It is remembered between runs (stored in the application data
folder, e.g. ``~/Library/Application Support/Product Creator/workspace.json`` on macOS; a development
run from source uses a separate ``Product Creator Dev`` folder, see :doc:`/developer-guide/development`).

* **File → Open Project Folder…** (``Cmd/Ctrl+O``) adds folders.
* The **Workspace** page (gear icon in the header) lists projects with their services and libraries, is
  the editor of the project model and lets you close a project.
* Running ``product-creator <folder>`` while the app is open adds the folder to the running window.

The **Scope** selector in the header chooses what the screens show: *All projects*, or — in a group per
project — the whole project (all its components) or one component (libraries are marked ``(lib)``).
Catalog pages show only the entries of the chosen scope; the choice is part of the address of every
menu page, so following the menu keeps it.

Navigation and saved screens
----------------------------

Under the menu every page shows **breadcrumbs** from its menu section to the page, e.g.
*Features › app › Navigate between pages* on a feature: every crumb but the last is a link (the context
crumb opens the features of that bounded context). **Back** and **Forward** go through the pages you
visited: the arrow buttons left of the crumbs, ``Cmd+[`` / ``Cmd+]`` on macOS (``Ctrl+[`` / ``Ctrl+]`` on
Windows and Linux; ``Alt+←`` / ``Alt+→`` outside text fields) and the back / forward buttons of the mouse.
The history survives a reload of the window (a change of the open projects or of the interface language).

Every screen remembers its **view**: filters, search and sorting of the lists (Features, Objects,
Workflows, Streams, Problems, Matrix), the chosen scope (a project or a component), the content language
tab of an entry, and on
the diagram the mode, the filters, the focus, the expanded objects, the zoom and the position. A screen
opened again, or after a restart, shows its saved view. A link that carries its own filters (a crumb, a
link from another page) wins and becomes the saved view; Back / Forward show the page as it was.

* **Reset view** (right of the crumbs) returns the current screen to its defaults;
* **Settings → Screens → Reset all screens** does it for every screen of the open projects.

The view is kept in the application data folder (``screen-state.json`` next to ``workspace.json``), per
project, or per set of projects when several are open; nothing is written into the project folder. A saved
view that no longer fits the catalog (a scope — a project or component — that is gone, a context or stream
that is gone, a diagram position
outside the diagram) is dropped and the screen opens with its defaults; the view of projects not opened
for 90 days is removed.

Interface language
------------------

Menus, pages and forms are in English, Russian or German. **Settings → Interface language** picks one;
*System* (the default) follows the language of the operating system and falls back to English. A change
reloads the windows. The setting belongs to this installation (the dev build keeps its own), and the
``PC_UI_LANGUAGE`` environment variable overrides it for one run (``en``, ``ru``, ``de``).

The interface language does not change the content: features, specs and their languages are set per
project (see :ref:`spec-languages`).

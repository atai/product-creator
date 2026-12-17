Installation
============

Requirements
------------

* Node.js 22+ and pnpm 11+ (the repository uses pnpm workspaces)
* macOS, Linux or Windows (Electron)
* Python 3.13+ only if you want to build this documentation (Sphinx 9.2)

Install a release
-----------------

Download the installer for your OS from https://github.com/atai/product-creator/releases/latest:

.. list-table::
   :header-rows: 1

   * - OS
     - File
     - Install
   * - macOS (Apple silicon)
     - ``product-creator-<version>-mac-arm64.dmg``
     - open the DMG and drag **Product Creator** to *Applications*
   * - Windows
     - ``product-creator-<version>-win-x64.exe``
     - run the installer (per-user, the folder can be changed)
   * - Linux
     - ``product-creator-<version>-linux-x86_64.AppImage``
     - ``chmod +x product-creator-*.AppImage`` and run it

Release builds for macOS are signed with a Developer ID and notarized by Apple, so they open without
warnings. **Windows builds are not code-signed** (by decision), and CI check builds are not signed on
any OS:

* **macOS** — right-click the app → **Open**, or run
  ``xattr -dr com.apple.quarantine "/Applications/Product Creator.app"``;
* **Windows** — SmartScreen shows *Windows protected your PC*: **More info** → **Run anyway**
  this happens on the first start of every Windows build.

Updates
~~~~~~~

An installed release checks for a new version at startup, downloads it in the background and installs
it when you quit the app. **File → Check for Updates…** checks on demand. The Linux ``.tar.gz`` does not
update itself; use the AppImage for that.

Development builds of every commit are available as artifacts ``product-creator-<OS>`` of the latest
successful **CI** run (https://github.com/atai/product-creator/actions); they are unsigned. See
:doc:`distribution` to build them yourself.

The installed app starts with the remembered workspace (empty on the first start): use
**File → Open Project Folder…**, or pass folders on the command line, e.g.
``open -a "Product Creator" --args ~/git/repo`` on macOS.

Error reports
-------------

Released versions send their unhandled errors to the error tracker of the Product Creator developers
(GlitchTip at ``error.y.ecooz.net``), so that errors are found and fixed without a report from you.
This cannot be switched off in the app. Builds from source send nothing.

An error report contains the error type, its first line and the stack trace in the app code, the app
version, the operating system, the Electron version and the screen of the app where it happened (for
example *Features*, never which feature). It never contains your projects: no catalog or YAML content,
no file contents, no paths inside your home folder, no MCP tokens or relay keys, no user name, host name or
IP address.

Install from source
-------------------

.. code-block:: bash

   git clone git@github.com:atai/product-creator.git
   cd product-creator
   pnpm install
   pnpm desktop:build          # builds apps/desktop into apps/desktop/out

Command line from npm (agents and CI)
-------------------------------------

The command line of Product Creator is published to npmjs.org as ``@atai-ecooz/product-creator``. It needs
Node.js 22+ and nothing else: it does not contain Electron or the window. Agents and CI use it without
the desktop app:

.. code-block:: bash

   npx @atai-ecooz/product-creator lint . --warnings      # validate the catalogs
   npx @atai-ecooz/product-creator spec --check .         # is the spec in the repository up to date?
   npx @atai-ecooz/product-creator skill --out .claude/skills/product-creator/SKILL.md
   npx @atai-ecooz/product-creator init --dry-run .       # what connecting this repository would write

A project or a CI job pins the version (``npx @atai-ecooz/product-creator@0.10.0 ...`` or
``npm install --save-dev @atai-ecooz/product-creator``, then ``npx product-creator ...``). The version of the
package is the version of the app, so the skill and the generated spec match the app of the same version.

The package runs ``init``, ``migrate``, ``lint``, ``spec`` (also ``spec --check``) and ``skill`` with the
output and exit codes of the desktop app. ``spec`` captures screenshots the same way as the desktop CLI when
the project configures them; pass ``--no-screens`` to reuse images that are already there. Without a command
it prints the usage and that the window needs the desktop app. Every subcommand accepts ``--help`` / ``-h``.

The fallback is the release archive: the installer of the desktop app from
https://github.com/atai/product-creator/releases/latest contains the same commands, and a source checkout
builds them (below).

Command line launcher
---------------------

The desktop package provides the ``product-creator`` command (``apps/desktop/bin/product-creator.mjs``).
Link it globally once:

.. code-block:: bash

   cd apps/desktop
   pnpm link --global          # makes `product-creator` available in your shell

After that ``product-creator`` can be started from any project folder (see :doc:`launching`).

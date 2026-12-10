Releases, signing and notarization
==================================

Product Creator reuses the signing and notarization setup that already works in Consolieri
(``atai/consolieri-desktop``): electron-builder with hardened runtime and the same entitlements,
electron-builder's built-in notarization (``notarytool``) driven by ``APPLE_*`` environment variables,
the Developer ID certificate passed as a base64 ``.p12`` in ``CSC_LINK`` and a tag-triggered
**Release** workflow that uploads the installers to a GitHub Release
(`PRODUCTCREATOR-21 <https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-21>`_).

Files
-----

.. list-table::
   :header-rows: 1
   :widths: 40 60

   * - File
     - Purpose
   * - ``apps/desktop/electron-builder.yml``
     - Targets, hardened runtime, entitlements, ``notarize: true``, ``publish`` (GitHub) for the
       auto-update feeds, files excluded from the package
   * - ``apps/desktop/resources/entitlements.mac.plist``
     - Hardened runtime entitlements (JIT, unsigned executable memory, DYLD env vars), same as Consolieri
   * - ``apps/desktop/resources/icon.*``
     - App icon: ``icon.svg`` source, ``icon.png`` (1024 px), ``icon.icns``, ``icon.ico``
   * - ``apps/desktop/scripts/dist.mjs``
     - ``pnpm desktop:dist`` wrapper: decides between signed and unsigned, notarized or not, and prints
       what is missing
   * - ``apps/desktop/src/main/updater.ts``
     - Auto-update with ``electron-updater`` from GitHub Releases
   * - ``.github/workflows/release.yml``
     - Release on ``v*`` tags: build macOS / Windows / Linux, publish a GitHub Release
   * - ``.github/workflows/ci.yml``
     - Checks and unsigned check builds on every push / pull request

How ``pnpm desktop:dist`` signs
-------------------------------

.. list-table::
   :header-rows: 1
   :widths: 20 40 40

   * - Platform
     - Signed when
     - Otherwise
   * - macOS
     - ``CSC_LINK`` + ``CSC_KEY_PASSWORD`` (Developer ID Application ``.p12``), or a
       *Developer ID Application* identity in the login keychain (local builds; the identity is pinned
       so electron-builder never picks *Apple Development*)
     - unsigned, not notarized (``mac.identity=null``)
   * - macOS notarization
     - ``APPLE_API_KEY`` (path to ``.p8``) + ``APPLE_API_KEY_ID`` + ``APPLE_API_ISSUER``, or
       ``APPLE_ID`` + ``APPLE_APP_SPECIFIC_PASSWORD`` + ``APPLE_TEAM_ID``, or
       ``APPLE_KEYCHAIN_PROFILE`` (a ``notarytool store-credentials`` profile)
     - signed only (``mac.notarize=false``); Gatekeeper warns after a download
   * - Windows
     - never: Windows builds are **unsigned by decision** (no code-signing certificate). ``WIN_CSC_LINK``
       + ``WIN_CSC_KEY_PASSWORD`` would still be honoured if a certificate is ever added
     - unsigned; SmartScreen warns (not counted as missing, ``PC_REQUIRE_SIGNING`` ignores Windows)
   * - Linux
     - not signed (AppImage / tar.gz)
     -

Every fallback is printed as ``[dist] warning: …`` and, in GitHub Actions, as a warning annotation and
a line in the job summary. ``PC_UNSIGNED=1`` forces an unsigned build; ``PC_REQUIRE_SIGNING=1`` turns
the fallbacks into an error.

Local signed build (macOS)
~~~~~~~~~~~~~~~~~~~~~~~~~~

With the *Developer ID Application* certificate in the login keychain
(``security find-identity -v -p codesigning``) ``pnpm desktop:dist`` signs automatically. To notarize
locally, store notarytool credentials once and point the build at the profile:

.. code-block:: bash

   xcrun notarytool store-credentials product-creator \
     --key ~/private_keys/AuthKey_<KEY_ID>.p8 --key-id <KEY_ID> --issuer <ISSUER_ID>
   APPLE_KEYCHAIN_PROFILE=product-creator pnpm desktop:dist

Check the result:

.. code-block:: bash

   APP="apps/desktop/dist/mac-arm64/Product Creator.app"
   codesign --verify --deep --strict --verbose=2 "$APP"
   spctl -a -vvv -t exec "$APP"     # "accepted, source=Notarized Developer ID" once notarized
   xcrun stapler validate "$APP"

Cutting a release
-----------------

A release version bump is done **only** through ``pnpm version:*``
(``scripts/version-manager.mjs``). Do not edit ``version`` in any ``package.json`` by hand, invent a
``CHANGELOG.md`` version header, or create a ``v*`` tag outside the script.

1. Commit all product work so the working tree is **clean**.
2. Run one of:

   .. code-block:: bash

      pnpm version:patch       # 0.1.3 → 0.1.4
      pnpm version:minor       # 0.1.3 → 0.2.0
      pnpm version:major       # 0.1.3 → 1.0.0
      pnpm version:prerelease  # 0.1.3 → 0.1.4-0
      pnpm version:set -- 0.2.0

3. The script refuses a dirty tree or a bump with no commits since the last release. It then:

   * sets **one** version on every workspace ``package.json`` (root, ``apps/*``, ``packages/*``,
     ``design-system``) — the next version is calculated from the root; packages that had drifted are
     synced on the same bump;
   * updates ``CHANGELOG.md`` (Keep a Changelog; moves ``## [Unreleased]`` into the new version section);
   * creates commit ``chore(release): X.Y.Z`` and annotated tag ``vX.Y.Z``.

   It does **not** push. Flags: ``--skip-commit`` (files only, no tag), ``--skip-tag``,
   ``--no-changelog`` (pass after ``--``, e.g. ``pnpm version:patch -- --skip-tag``).
   ``pnpm version:status`` shows drift across packages; ``pnpm version:current`` prints the root version.

4. Push yourself: ``git push && git push --tags``.

5. The **Release** workflow checks that the tag matches ``apps/desktop/package.json`` (electron-updater
   feeds use that version), builds the three platforms, verifies the macOS signature (``codesign``,
   ``spctl``, ``stapler``) and publishes a GitHub Release with generated notes. Tags with a suffix
   (``v0.2.0-beta.1`` or a ``version:prerelease`` tag) become pre-releases.

6. In the same run the job ``npm`` (needs only the validation, so a failing installer build does not hold
   it back) publishes the CLI as ``@atai-ecooz/product-creator`` to npmjs.org through Trusted Publishing
   (`PRODUCTCREATOR-68 <https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-68>`_); see :ref:`release-npm`.

A release can be re-run for an existing tag with *Run workflow* (input ``tag``).

Release assets:

* macOS: ``product-creator-<v>-mac-arm64.dmg`` (the DMG itself is signed, notarized and stapled by
  ``scripts/dist.mjs`` after electron-builder, which only notarizes the ``.app``), ``.zip`` (what
  auto-update downloads), ``latest-mac.yml``;
* Windows: ``product-creator-<v>-win-x64.exe`` (NSIS), ``.zip``, ``latest.yml`` — unsigned, the release
  notes tell users how to get past SmartScreen;
* Linux: ``.AppImage``, ``.tar.gz``, ``latest-linux.yml``.

.. _release-npm:

The npm package
---------------

``packages/cli`` builds the command line without Electron (``pnpm --filter @atai-ecooz/product-creator build``):
``esbuild`` bundles ``apps/desktop/src/main/cli.ts``, ``@pc/core`` and the skill text of ``@pc/mcp`` into
``dist/product-creator.mjs`` (the core is not published on its own). Packages from npm stay external; the
build writes them, with the versions the workspace packages declare, into ``dependencies`` of
``packages/cli/package.json`` (commit that file when it changes). ``bin/product-creator.mjs`` starts the
bundle; ``files`` lists only ``bin``, ``dist`` and ``README.md`` (the README of the package, committed in
``packages/cli``: the page of the package on npmjs.com, with absolute links only; it is not the root README).
The package has the version of the app: ``pnpm version:*`` syncs it with the other ``package.json`` files.

``pnpm --filter @atai-ecooz/product-creator test`` builds the package, packs it with ``npm pack``, installs the
tarball with npm into an empty folder and runs it there (no ``electron`` in ``node_modules``; ``lint``,
``spec --check``, ``skill``, ``init --dry-run`` give what the desktop CLI gives); it needs the npm registry
for the dependencies. ``... test release`` checks the workflow job.

The job ``npm`` of ``release.yml`` (permissions ``contents: read`` and ``id-token: write``) checks that the tag
equals the package version, builds, packs, installs the tarball into an empty folder, runs it, makes sure
npm is 11.5.1 or later (Trusted Publishing needs it), and publishes with ``npm publish --access public``. A
version with a suffix is published with ``--tag next``, so a prerelease never becomes ``latest``. No other
job waits for it, so a failed publish fails only this job; the installers and the GitHub Release go on.

The job publishes through npm Trusted Publishing (OIDC of GitHub Actions): it reads no token and no secret
(there is no ``NPMJS_TOKEN``), and npm makes the provenance statement itself.

* The package ``@atai-ecooz/product-creator`` on npmjs.org has the **Trusted Publisher** (package
  *Settings*, *Trusted Publisher*, GitHub Actions): organization or user ``atai``, repository
  ``product-creator``, workflow filename ``release.yml``, no environment.
* The first version was published by hand (a package must exist before a Trusted Publisher can be set for
  it); every later version comes from the workflow.
* A version that is already on npm is not published again, so a re-run of the release for the same tag is safe.

Auto-update
-----------

``electron-updater`` checks GitHub Releases of ``atai/product-creator`` once at startup in an installed
build, downloads a newer version in the background and installs it on quit; **File → Check for
Updates…** checks on demand. It is off in development, in the Linux ``.tar.gz`` (only the AppImage can
update itself) and with ``PC_DISABLE_AUTO_UPDATE=1``. macOS installs updates only into a signed app.

GitHub secrets
--------------

Set under **Settings → Secrets and variables → Actions → Secrets** of ``atai/product-creator`` (the same
names and formats as in Consolieri, so the values can be copied from there):

.. list-table::
   :header-rows: 1
   :widths: 30 25 45

   * - Secret
     - Platform
     - Value
   * - ``MAC_CSC_LINK``
     - macOS
     - base64 of the *Developer ID Application* ``.p12`` (``base64 -i cert.p12 | tr -d '\n'``)
   * - ``MAC_CSC_KEY_PASSWORD``
     - macOS
     - ``.p12`` export password
   * - ``APPLE_API_KEY``
     - macOS notarization (preferred)
     - base64 of the App Store Connect ``AuthKey_<KEY_ID>.p8`` (or the raw PEM)
   * - ``APPLE_API_KEY_ID``
     - macOS notarization (preferred)
     - Key ID
   * - ``APPLE_API_ISSUER``
     - macOS notarization (preferred)
     - Issuer ID (UUID)
   * - ``APPLE_ID`` / ``APPLE_APP_SPECIFIC_PASSWORD`` / ``APPLE_TEAM_ID``
     - macOS notarization (alternative)
     - Apple ID, app-specific password, 10-character Team ID; used only when the API key set is
       incomplete
   * - ``SENTRY_DSN``
     - all (error reporting)
     - DSN of the GlitchTip project ``ecooz/product-creator``; built into the app
   * - ``SENTRY_AUTH_TOKEN``
     - all (source maps)
     - GlitchTip API token with release write access; uploads the source maps of the release

No Windows secrets are needed: Windows builds are published unsigned.

Optional repository **variable** ``PC_REQUIRE_SIGNING=true`` makes the Release workflow fail instead of
publishing unsigned installers. ``GITHUB_TOKEN`` is provided by Actions (``contents: write``).

In a good macOS release log you see ``identityName=Developer ID Application: …``, ``Notarization
strategy: App Store Connect API key``, ``notarization successful`` and
``source=Notarized Developer ID`` from ``spctl``. ``Apple Development: …`` means the wrong certificate
was exported.

Error reporting (GlitchTip)
---------------------------

Release builds report unhandled errors of the main process (including the MCP server), the preload and
the renderer to the self-hosted GlitchTip ``https://error.y.ecooz.net`` (Sentry protocol, project
``ecooz/product-creator``) with ``@sentry/electron``
(`PRODUCTCREATOR-26 <https://ecooz.youtrack.cloud/issue/PRODUCTCREATOR-26>`_, feature
``app.error.report``, stream ``app.error_lifecycle``).

.. list-table::
   :header-rows: 1
   :widths: 40 60

   * - File
     - Purpose
   * - ``apps/desktop/src/shared/sentry.ts``
     - Release (``product-creator@<version>``), environment (``production``, or ``prerelease`` for a
       version with a pre-release tag), what is collected and the scrubber of events and breadcrumbs
   * - ``apps/desktop/src/main/sentry.ts``
     - ``initErrorReporting()`` before ``app.ready``; passes ``--pc-error-reporting=on|test`` to the window
   * - ``apps/desktop/src/renderer/src/sentry.ts``
     - Renderer SDK, started only when the main process reports; events go through the main process
   * - ``apps/desktop/scripts/sourcemaps.mjs``
     - Run by ``dist.mjs`` before electron-builder: injects debug ids, uploads the source maps for the
       release, then removes every ``.map`` from ``out/``
   * - ``apps/desktop/scripts/sentry-check-release.mjs``
     - ``pnpm sentry:check-release [version]``: acceptance against GlitchTip

**When it is on.** Only in a packaged build whose ``SENTRY_DSN`` was set at build time (the Release
workflow). Local, CI and dev builds have an empty DSN and initialize nothing. There is no opt-out in the
app (product decision); the user guide (:doc:`../user-guide/installation`, *Error reports*) says what is sent.

**What leaves the machine.** No user or IP, no host name, no request bodies, headers, cookies or query
strings, no local variables of stack frames, no source lines, no ``extra``. Native crash dumps, console
breadcrumbs and screenshots are off. Every text is scrubbed: MCP tokens (``pcmcp_``), relay keys
(``rld_``, ``rly_``), ``Bearer``/``Basic`` values and paths inside a home folder are replaced; an error
message keeps its first line (parsers quote YAML or JSON content after it); hash routes keep their first
segment (``#/features/<id>`` → ``#/features``), because the rest names catalog entries. Tracing is off.

**Source maps.** Production builds emit *hidden* maps (no ``sourceMappingURL`` in the bundles).
``sentry-cli sourcemaps inject`` adds debug ids, ``sentry-cli sourcemaps upload --release`` sends them as an
artifact bundle (GlitchTip 7 accepts them), and the maps are removed before packaging;
``electron-builder.yml`` also excludes ``**/*.map``. Without ``SENTRY_AUTH_TOKEN`` the release still builds
and the job summary says the maps were not uploaded (a warning when the build has a DSN).

**Checking a release.** Start the installed release once with ``PC_ERROR_REPORT_TEST=1``: the main
process and the renderer each raise an unhandled *Product Creator error reporting test* error a few
seconds after start (the main one shows Electron's error dialog). Then:

.. code-block:: bash

   pnpm sentry:check-release 0.3.0     # version defaults to apps/desktop/package.json

The token comes from ``SENTRY_AUTH_TOKEN`` or ``GLITCHTIP_AUTH_TOKEN`` (``project:read``); URL, organization
and project default to ``https://error.y.ecooz.net``, ``ecooz``, ``product-creator`` (override with
``SENTRY_URL``, ``SENTRY_ORG``, ``SENTRY_PROJECT``).

It passes when both events exist for that release, with an environment and a stack mapped to the
TypeScript sources.

Package size
------------

The app bundle is mostly Electron itself (~250 MB of frameworks on macOS). The application part
(``app.asar`` + ``app.asar.unpacked``) was cut from ~97 MB to ~22 MB, the macOS app from 355 MB to
279 MB and the DMG from 153 MB to 125 MB (PRODUCTCREATOR-21):

* Prisma schemas are parsed with ``@prisma/prisma-schema-wasm`` (``get_dmmf``) instead of
  ``@prisma/internals``, which also shipped the query and schema engines;
* only ``typescript/lib/typescript.js`` is packaged (no ``tsserver``, ``tsc``, lib ``.d.ts`` files or
  localized diagnostics): the code parser only calls ``ts.createSourceFile``.

Regenerating the icon
---------------------

``apps/desktop/resources/icon.svg`` is a placeholder until there is a brand asset. Render it to a
1024×1024 ``icon.png`` and run ``pnpm --filter desktop icons:build`` (``png2icons``, as in Consolieri) to
regenerate ``icon.icns`` and ``icon.ico``.

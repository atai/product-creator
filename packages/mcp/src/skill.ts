import { createHash } from 'node:crypto';
import type { WorkPackage } from '@pc/core/spec/work';

/**
 * The skill of Product Creator for agents (PRODUCTCREATOR-61, mcp.skill.serve): the PC flow step by step, its
 * rules and the tools of each step. One source: the MCP server serves it as a prompt and a resource, the server
 * instructions point to it, and `product-creator skill --out` writes it as SKILL.md. It is versioned with the app.
 *
 * Two roles (PRODUCTCREATOR-63): the planner plans with the owner and hands the work over; the implementer gets
 * a brief (the prompt `implement`: the role, the work package, the report form) and works from it only. The brief
 * starts with a proof of its size and ends with the same code, so that a cut brief is found (`sealBrief`).
 */
export const SKILL_NAME = 'product-creator';
export const SKILL_URI = 'product-creator://skill';
export const SKILL_DESCRIPTION =
  'Work with a Product Creator catalog through its MCP server: plan features and changes, get them approved by the product owner, build from the work package, verify, implement. Use for any task on a project that has a product-creator.yml.';

export type SkillScope = 'read' | 'write';

/** The MCP prompt that gives the brief of an implementer (PRODUCTCREATOR-63) */
export const IMPLEMENT_PROMPT = 'implement';
export const IMPLEMENT_DESCRIPTION =
  'The brief of an implementer for an approved change (or a feature): the implementer role, the work package and the report form, ready to start a new agent with.';

/** The read tools an implementer may use to read more than the brief */
const READ_TOOLS = ['get_catalog_entry', 'get_work_package', 'get_spec', 'list_catalog'];

/**
 * The first line of the brief and of the report. The brief states it, the implementer makes it again from the text
 * it got: the same line means that all of the brief arrived.
 */
export const PROOF_PREFIX = 'Brief proof:';
/** The last line of the brief: its code is the code of the first line */
export const END_PREFIX = 'End of the brief:';

/** What the implementer does and must not do (PRODUCTCREATOR-63, mcp.flow.plan R1, mcp.skill.serve R11, mcp.flow.accept R4, R5, mcp.flow.economize R1 to R3) */
export const IMPLEMENTER_ROLE = `## The implementer

You build an approved change. Everything you need is in the brief; the plan was made and approved without you,
and you do not talk to the product owner.

1. **Check that you have all of the brief, before any code.** Its first line states its size in bytes, its number
   of entries and of criteria, and a code; its last line has the same code. The size is the byte count of the brief
   as it is handed over, with the line break at the end. Save it to a file exactly as you got
   it (use the file if it came as one; never retype, shorten or summarise it), and in the folder of the file run
   this (the file is \`brief.md\` here; on a system without \`shasum\` use \`sha256sum\`):

   \`\`\`sh
   f=brief.md
   head -n 1 "$f"
   code=$(head -n 1 "$f" | sed 's/.*code=//')
   echo "${PROOF_PREFIX} size=$(wc -c < "$f" | tr -d ' ') entries=$(grep -c '^- entry: ' "$f") criteria=$(grep -c '^  verify: ' "$f") code=$(printf '%s' "$(sed -e "1s/$code/0000000000000000/" -e "\\$s/$code/0000000000000000/" "$f")" | shasum -a 256 | cut -c1-16)"
   grep . "$f" | tail -n 1 | cut -c1-120
   \`\`\`

   It prints three lines. The second must be exactly the first, and the third must be \`${END_PREFIX} code=\` and the
   same code. If it is not so, a command fails, or you could not read all of the brief, **stop**: write no code, and
   report what differs, in the report form (below). The check proves that the file is complete, not that you read it:
   read all of the file as well, in parts, to its last line, and make sure the tool did not cut long lines. The
   package is one very long line: read it in pieces (for example by bytes, with \`head -c\` and \`tail -c\`) or formatted as
   JSON. A file that the planner hands over with the brief comes with its size in bytes: check it with \`wc -c\` before
   you use it, and stop the same way if it differs.
2. Work from the brief only (and the files handed over with it): the work package in the brief is the plan. Read
   the code places it names and whatever code you need around them. To read more of the catalog use the read tools
   only (${READ_TOOLS.map((t) => `\`${t}\``).join(', ')}).
   - **Batch independent tool calls** in one turn: read 4–8 independent files per turn. Calls that need the result
     of a previous call stay sequential and are not forced into the same parallel batch. Aim for at most 35 turns
     for a typical change.
   - **Do not read a file longer than 200 lines in full**: use a line range of at most 120 lines or a targeted
     search (\`grep -n\`). A file of 200 lines or fewer may be read in full.
3. Write the code, the tests and the documentation the work needs (the docs folder of the project), and keep
   the translations of the texts you add or change in every language of the project.
   - Write or edit 3–5 independent files per turn when they do not depend on each other; combine sequential shell
     checks into one turn when you can.
4. Run **every** \`verify\` of the checklist and the project checks (the automatic checks) and report their
   results. A \`verify\` must really check its criterion; if it does not, say so in the report. Never claim a
   check you did not run.
   - Give every program you start a time limit, so that it ends also on an error. A script that uses MCP closes
     its session.
   - Keep command stdout compact (trim verbose output, for example with \`tail\`). While iterating, run targeted
     unit tests; run the full project type-check, lint and test suite once at the end. Skip live end-to-end checks
     when no live stack is running, and record that skip under Not verified. Project checks that run without a live
     stack are not skipped.
   - Run \`validate_catalog\` and report the \`code_call_*\` and \`code_field_*\` problems of the entries of your change
     (the comparison of links with the code) under "Gaps of the plan"; never fix them in the catalog.
5. Report in the report form (below) and stop. If the planner asks you for a short state report instead (what is done
   and verified, what fails and why, what you tried), give it.

**Never change the plan or the catalog**: no \`apply_plan\`, \`update_catalog_entry\`, \`set_change_lifecycle\`
or \`implement_change\`, and no edits of the catalog files by hand. When the plan has a gap (a requirement you
cannot satisfy as written, a missing criterion, a \`verify\` that does not really check its criterion), do not
fix the plan: report it as a gap. The planner decides. Do not commit, push or change versions.`;

/** The fixed form of the report of an implementer (PRODUCTCREATOR-63, mcp.flow.accept R1, mcp.skill.serve R11, mcp.flow.accept R4) */
export const REPORT_FORM = `## The report form

The report of the implementer starts with one line, made from your own check of the brief (step 1 of your role),
not copied from the brief: the second line that the check printed.

\`${PROOF_PREFIX} size=<n> entries=<n> criteria=<n> code=<code>\`

The planner does not accept a report without this line, or with other values than the brief states. Then come
exactly these parts:

1. **Checklist**: for every acceptance criterion of the checklist: the entry, the id, the \`verify\` command
   that was run and PASS or FAIL; for a FAIL the last lines of its output.
2. **Project checks**: the result of each check of the project (typecheck, lint, tests with counts per package,
   docs).
3. **Not verified**: what could not be verified, and why.
4. **Gaps of the plan**: what in the plan was unclear, contradictory, missing or not checkable as written.
5. **Files changed**: one line per file with what changed.`;

/** The parts of the report, in order (the tests and the planner check a report by them) */
export const REPORT_PARTS = ['Checklist', 'Project checks', 'Not verified', 'Gaps of the plan', 'Files changed'] as const;

const utf8 = (text: string): number => Buffer.byteLength(text, 'utf8');
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();
const ZERO_CODE = '0'.repeat(16);

/**
 * Puts the proof around the body of a brief (mcp.skill.serve R11). The first line states the size, the number of
 * entries and of criteria, and a code; the last line has the same code. The size is the UTF-8 bytes of the brief
 * as it is handed over, with the line break at the end (the size is inside the text, so the digits are counted:
 * the size is found by repeating until it is stable). The code is the first 16 characters of the SHA-256 of the
 * text without the line break at the end, with both codes set to zeros, so any change of the content changes the
 * code. The same text always gives the same code: nothing in it is random or from the clock.
 */
export function sealBrief(body: string, entries: number, criteria: number): string {
  const build = (size: number, code: string) => `${PROOF_PREFIX} size=${size} entries=${entries} criteria=${criteria} code=${code}\n\n${body}\n\n${END_PREFIX} code=${code}`;
  let size = 0;
  for (let i = 0; ; i++) {
    const next = utf8(build(size, ZERO_CODE)) + 1; // + 1: the line break at the end of the handed-over brief
    if (next === size) break;
    if (i > 20) throw new Error('The size of the brief does not settle');
    size = next;
  }
  const code = createHash('sha256').update(build(size, ZERO_CODE), 'utf8').digest('hex').slice(0, 16);
  return `${build(size, code)}\n`;
}

/**
 * The brief of an implementer (PRODUCTCREATOR-63, mcp.skill.serve R7, R11): the role, the report form, the work and
 * the work package, as one text to start a new agent with. Every line that the check of the role counts (an entry,
 * a criterion) is one line of its own; free text is on one line or quoted, so it cannot be taken for one.
 */
export function implementBrief(pkg: WorkPackage, project: { slug: string; name: string }): string {
  const target = 'change' in pkg.target ? `change ${flat(pkg.target.change)}` : `feature ${flat(pkg.target.feature)}`;
  const goals = pkg.context.goals.map((g) => flat(`${g.id} ${g.name}`)).join(', ');
  const update = [
    pkg.update.docs ? `the documentation in \`${flat(pkg.update.docs)}\` (user and developer guides)` : 'the documentation of the project',
    `the translations of the texts you add or change (languages: ${pkg.update.languages.map(flat).join(', ')})`,
  ];
  const entries = pkg.entries.length ? pkg.entries.map((e) => `- entry: ${flat(`${e.kind} ${e.id}`)} (${flat(e.op)})`).join('\n') : '- (no entries)';
  const checklist = pkg.checklist.length
    ? pkg.checklist.map((c) => `- ${flat(`${c.entry} ${c.id}`)}: ${flat(c.text)}\n  verify: ${c.verify ? `\`${flat(c.verify)}\`` : 'none (report it as a gap)'}`).join('\n')
    : '- (no acceptance criteria: report it as a gap)';
  const description = pkg.description ? `\n\n${pkg.description.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}` : '';
  const body = `# Brief: implement the ${target} of ${flat(project.name)}

You are the **implementer** of the ${target} "${flat(pkg.name)}" (${pkg.lifecycle}) of the product ${flat(project.name)}
(MCP project \`${flat(project.slug)}\`).

${IMPLEMENTER_ROLE}

${REPORT_FORM}

## The work

${flat(pkg.name)}${description}

- Tickets: ${pkg.tickets.map(flat).join(', ') || 'none'}${goals ? `\n- Goals: ${goals}` : ''}
- Besides the code, update: ${update.join('; ')}.

Entries of the work package:

${entries}

Checklist (run every verify):

${checklist}

## The work package

As \`get_work_package\` returns it: per entry only what the work adds, changes or removes, the context it
touches (objects, calls, code places, goals), the issues and the checklist.

\`\`\`json
${JSON.stringify(pkg)}
\`\`\``;
  return sealBrief(body, pkg.entries.length, pkg.checklist.length);
}

const READ_ONLY = `## This session is read-only

The write tools are not available. You can read the catalog, the spec and the work packages, and check plans
with validate_plan. To plan or implement, ask the user to set **Settings → MCP → scope** to read-write in
Product Creator. Never edit the catalog YAML by hand instead: that skips every check.`;

/** The skill as Markdown; a read-only session gets the read-only note instead of the write steps */
export function skillText(scope: SkillScope = 'write'): string {
  const write = scope === 'write';
  return `# Product Creator: how to work

Product Creator (PC) keeps the product as a checked model: features, business objects, workflows and streams in
YAML, linked to goals, code, tickets and tests. People and agents plan in the model first; the code follows an
approved plan. Work through the MCP tools, never by editing the catalog files.

## Two roles

- The **planner** talks to the product owner: configures itself (1), plans in the catalog (2), gets the
  approval (3), hands the work over with a brief (4), accepts the report and makes the detailed checks (7) and implements
  the change (8).
- The **implementer** is a fresh agent that gets the brief: it works from the brief only, writes the code (5),
  runs the automatic checks (every verify and the project checks) and reports their results in the report form (6). It never changes the plan: a gap goes back to the
  planner.

Both roles in one agent are only for a client that cannot start sub-agents: that agent plays them in turn, and
still works from the brief in steps 5 and 6.

## 1. Configure yourself (every session)

0. A repository without \`product-creator.yml\` is connected first: \`product-creator init [folder]\` (\`--dry-run\` lists what it
   would write; \`--name\`, \`--slug\`, \`--catalog-root\`, \`--language\`, \`--issue-url\` set the project). It refuses a folder that is already a project.
1. \`list_projects\`, then \`get_project\` for the project you work on. Note:
   - **goals** (G1, G2, …): every feature and stream must serve at least one;
   - **languages**: the first is primary; keep the translations of the others when you change texts${write ? '\n     (`update_catalog_entry` with `i18n`)' : ''};
   - **checks**: \`mode\` advisory (the default: design problems are reported one level milder) or strict, and
     per-code overrides;
   - **tracker**: ticket keys of entries (\`tickets\`) link there.
2. \`validate_catalog\`: know the problems that exist before you start, so you do not take them for yours.
${write ? '' : `\n${READ_ONLY}\n`}
## 2. Plan in the catalog

- Look before you add: \`list_catalog\`, \`get_catalog_entry\`, \`find_duplicates\`, \`get_schema\`.
${write ? '- New entries and changes are written as a plan: `validate_plan`, then `apply_plan` with the same changes.\n  A plan that adds errors is rejected with the issues; fix the plan, never the checks.' : '- A plan is checked with `validate_plan`; it writes nothing. A plan that adds errors comes back with the issues; fix\n  the plan, never the checks.'}
- **Read the size report.** ${write ? '`validate_plan` and `apply_plan` with `change` return' : '`validate_plan` with `change` returns'} \`size\`: its \`verdict\` is go, warn or
  no-go, and \`parts\` lists each part over a limit (\`what\`, \`size\`, \`warn\`, \`block\`, \`advice\`: what to split).
  - **warn**: split the work into smaller changes, or tell the owner about it before the approval.
  - **no-go**: the work cannot be handed over: the prompt \`${IMPLEMENT_PROMPT}\` and \`get_work_package\` return only the
    report. Split the plan into smaller changes or entries. Never hand the work over another way (a brief of your
    own, \`get_change\`, files), and never edit the limits: only the owner changes them, in the project form of the app.
- **Close the approval gaps.** ${write ? '`validate_plan` and `apply_plan` return' : '`validate_plan` returns'} \`approval_gaps\` apart from \`introduced\`: what a draft feature still lacks to be agreed (no
  description, no requirements, a requirement without acceptance, an open question, a criterion without \`verify\`), each with
  the level it will have when approved. They do not make \`ok\` false. Close them before you show the change to the owner, or
  name each gap you leave and why (an open question is the owner's to answer).
- Entries that are **approved or implemented** are not edited directly: plan into a **change**
  (${write ? '`apply_plan`' : '`validate_plan`'} with \`change\`: the ticket key). New entries of the same ticket go into the change too, so the
  owner approves the whole ticket with one button.
- Every feature: description, requirements (R1…), acceptance criteria (A1…) that cover them, each with a
  \`verify\` command that really checks it; \`goals\`; \`objects\` it reads or writes; \`tickets\`; \`source_file\`
  and \`code_refs\` where the code will be.
- Criteria name boundary examples: a case at the edge where the rule applies, and one where it must **not** apply.
- **Describe the current state.** The texts of requirements, criteria and descriptions describe the product as it
  is, not how it changes: no transition wording ("was removed", "removed", "until", "former", "now",
  «удалён», «раньше», «бывший»). What a change removes simply stops being mentioned; history lives in git and the
  changelog.
- Compare each new requirement with the requirements of the other features for the same screen, document or file
  (\`list_catalog\`, \`get_catalog_entry\`). Resolve each contradiction in the plan before the approval, and write into
  the criteria what must **not** appear there.
- **Compare with the feature matrix.** Before adding or renaming a feature, compare its action and its split with the
  similar entities in \`get_feature_matrix\`. A difference is a question: explain it to the owner or correct the plan
  before the approval. Never add a feature only to fill an empty cell.
- A new screen: the plan has the user path (each step a person takes) and the place of each step in the menu.
- **A \`verify\` is a command that runs now** or will run once the code exists: a test filter
  (\`pnpm --filter <pkg> test <name>\`), a script, a smoke run; it may build the app first. A placeholder or a
  description is not a verify. Settle verify commands while planning: after approval, changing them changes an
  approved entry, which is a change like any other and needs a new approval. A criterion about a screen gets a UI
  or smoke check; put smoke scripts in the repository (e.g. \`apps/<app>/scripts/\`) so the verify can name them.
- To round-trip an entry, send \`get_catalog_entry\`'s \`entry\` back as \`data\` (an existing entry needs no
  \`component\`; \`created\` / \`updated\` may stay, the storage sets them).
- Write the texts in the primary language and the translations of the other languages.
- **Link check.** Set \`links_check: auto\` on every feature and business object of the plan where it can work
  (a feature needs a symbol in \`code_refs\` or a \`source_file\` of its own, TypeScript; an object needs a table and a Prisma
  model). Keep \`agent\` only where \`links_check_unavailable\` (\`validate_plan\`, \`validate_catalog\`) gives a reason, or
  where the calls of the feature go through channels the comparison does not follow (IPC, MCP tool calls of an agent,
  events), and name the reason to the owner. HTTP calls of the API of the app and the handlers built by a factory are followed. In auto the application compares the links with the code and reports \`code_call_*\` and
  \`code_field_*\`.
- **Try the plan before the approval**, on a copy of the project, never on the real catalog:
  - run every check the plan adds or tightens (each new or changed \`verify\`); where the code it needs does not exist
    yet, run its nearest equivalent; run a check of output (a file, a document, a screen) also in another folder
    and in another language and sort order than your own;
  - run the checks that read the catalog (lint, spec, generated documents) with the change in it, and again on a
    second copy where the change is **implemented** (the proposed versions written into the entries, the drafts as
    approved), not only written;
  - put what you find into the plan, and keep a list of what you could not try;
  - give every program you start a time limit, so that it ends also on an error (here and in step 7), and close the
    session of a script that uses MCP.

## 3. Wait for the approval

Show the owner what you planned (the change, or the draft entries), the findings of the trial, what you could not
try, every warn of the size report and, for a new screen, the user path with the place of each step in the menu.
Then stop. **Never approve a change, a feature or any entry yourself** (\`set_change_lifecycle\` approved, lifecycle:
approved): approval is the decision of the product owner, made in the app (*Approve* buttons) or explicitly in the
conversation.

## 4. Hand the work over (planner)

- The prompt \`${IMPLEMENT_PROMPT}\` with the change (or a feature) gives the **brief** of the implementer: the
  implementer role, the work package and the report form, in one message (at no-go it is an error: step 2). The brief
  starts with its size, its number of entries and criteria and a code, and ends with a line with the same code: the
  implementer checks them before any code.
- The brief carries the **token-economy rules** of the implementer role (batch independent tool calls, limited reading
  of large files, compact command output and a single final run of the project checks).
- Large work goes in stages: hand over one stage, accept its report (step 7), then the next.
- A new implementer that takes over after a stop (step 7) gets the state report as a file.
${write ? `- Known defects go to a **new** implementer (after two rejected reports, or in a later change) as criteria added to
  the plan with \`apply_plan\`, with the full package of each feature they concern (\`get_work_package\` with
  \`feature\`: a package of a change holds only the differences) and the state report, each as a file. Where a
  criterion in the package of the new implementer already covers a defect, add none: name the defect and that
  criterion in the state report. Criteria added to an approved change set it back to draft: the owner approves it
  again.
` : ''}- **Start the implementer as a sub-agent whenever your client can start one.** The owner working by this flow is
  the request to do so: do not ask again. Give it the brief whole, as the prompt returned it (best as a file:
  never retyped, shortened or summarised), and add only what the package cannot know (e.g. how to reach the MCP
  server) and the files this step and step 7 name (a state report${write ? ', full packages' : ''}), each with its size in bytes.
  The message besides the brief is short and repeats none of the rules of the brief or the plan.
- If your client lets you choose the model of a sub-agent, choose a cheaper model than your own that can still
  do the work; if it does not, use the default model.
- Only when your client cannot start sub-agents, play both roles yourself: build from the brief (steps 5 and 6)
  as if you were a fresh agent.
- The brief, with those files, is the whole hand-off: whatever the implementer needs and the package lacks belongs in
  the plan.

## 5. Build from the work package (implementer)

- The work package (in the brief, or \`get_work_package\` with the change): what is new or changed (decisions,
  constraints and open questions in full), the objects and calls it touches, the code places (\`source_file\`,
  \`code_refs\` with paths), the goals, the description of the change, what to update besides the code (the
  docs folder, the languages), the issues and the **checklist** of acceptance criteria with their \`verify\`
  commands. Read it before writing code.
- Entries of the ticket approved directly (no change): one \`get_work_package\` per feature; business objects,
  workflows and streams have no package, read them with \`get_catalog_entry\`. Find them with \`list_catalog\`
  (\`query\`: the ticket key).
- **Batch independent tool calls**: read 4–8 independent files per turn, write or edit 3–5 independent files per
  turn, and combine sequential shell checks; the target is at most 35 turns for a typical change. Calls that need
  the result of a previous call stay sequential. Do not read a file longer than 200 lines in full: use a line range
  of at most 120 lines or a targeted search (\`grep -n\`); a file of 200 lines or fewer may be read in full.
- Write the code. When the code needs something the plan does not have, do not change the plan: report it as
  a gap of the plan, and the planner changes it (a planned change of an approved change sets it back to draft:
  the owner approves it again).

## 6. Verify and report (implementer)

- Run **every** \`verify\` of the checklist and the project checks (the automatic checks). A criterion without \`verify\`, or whose
  \`verify\` does not really check it (a criterion about a screen needs a UI or smoke check, not a unit test of
  the core), is not done: write the test it names, or report it as a gap.
- Keep command stdout compact (trim verbose output, for example with \`tail\`). While iterating, run targeted unit
  tests; run the full project type-check, lint and test suite once at the end. Skip live end-to-end checks when no
  live stack is running, and record that skip under Not verified. Project checks that run without a live stack are
  not skipped. Batch independent tool calls the same way as in step 5 (target at most 35 turns).
- Update the documentation the change affects (user and developer guides of the project) and the
  translations of the texts you changed.
- Report the results of the automatic checks and what was not verified in the report form, short: for a failed
  check the last lines of its output. Never claim a check you did not run.

## 7. Accept the report (planner)

- The report starts with the line \`${PROOF_PREFIX} size=… entries=… criteria=… code=…\`. Take the report only if that line
  is the first line of the brief: otherwise the implementer did not check the brief; send it back.
- Check the report against the checklist of the package: every criterion is there, with its command and PASS or
  FAIL (the last lines of the output for a FAIL).
${write ? `- **Record the usage.** Record the tokens your client reported for your own planning on the change with \`record_usage\`
  (\`role\` planner, \`change\`, \`agent\`, \`model\` and/or \`total\`, a \`run\` id, the parts it reports; \`source\` as appropriate).
  After each run of a sub-agent, record the tokens your client reported for that run (\`role\` implementer or reviewer,
  \`change\`, \`agent\`, \`model\` and/or \`total\`, the same \`run\` id for that run, the parts it reports; \`source\`
  notification when they come from the completion notification; \`sent_bytes\` the bytes you handed over (the cover letter
  and the brief), \`received_bytes\` the bytes of the report you got back; \`features\` when the run worked on some features of the
  change only). When several models are reported for one run, record each model separately (the same \`run\` id; a retry of the
  same run and model replaces its record). When your client reports nothing, nothing is recorded: never estimate or invent numbers,
  usage that is not reported is shown as no data (\`get_usage\`, the Token spent mode of the Graph page).
` : ''}- The detailed checks are yours, not the implementer's: break each new check of a requirement once (undo the code
  it guards, see the check fail, restore the code); run the verifies you doubt yourself, each with a time limit.
- **Review the links** of every entry of the change that is in \`links_check: agent\`: the prompt \`check_links\` (\`id\`, \`kind\`
  feature or business_object) gives a review agent the links, the code paths, the questions and the answer form. Start a
  sub-agent of a cheaper model than your own where your client can start one; otherwise review them yourself. The
  review changes nothing. Put the confirmed differences (missing, extra) into the plan, and set \`auto\` where the message says
  it can be set. Also run \`validate_catalog\`: the \`code_call_*\` and \`code_field_*\` problems of the entries in auto are
  differences to settle too.
- Visual work (documents, screens): look at the result yourself, on real data of every variant, before you rely on
  the checks.
- An existing criterion failed, or the work breaks a requirement that the plan already has: the report goes back to
  the same implementer. The plan does not change, and no approval is needed.
- The plan lacks something (a missing criterion or requirement, or one that cannot be satisfied as written): that is a
  gap of the plan, and it is the planner's. Change the plan (a planned change of an approved change sets it back to
  draft: the owner approves it again) and hand the rest over again.
- After two rejected reports of one implementer, stop the work and ask that implementer for a short state report (what
  is done and verified, what fails and why, what it tried). Check it: never take a report on trust. If it cannot
  answer, write the state report yourself from what you checked, and say so in it. Then continue with a new
  implementer (step 4).

## 8. Implement (planner)

${write ? '- `implement_change` writes the proposed versions of an approved change into its entries as they are (all or\n  nothing) and marks the change implemented. An entry proposed as draft is written as approved (the owner approved it with\n  the change; the answer lists these entries); every other lifecycle is written as proposed. It never sets\n  `implemented`. A draft, stale or conflicting change is refused with the reason: fix that, do not work around it.\n- Then set every entry whose code is done and verified to `implemented` with `update_catalog_entry`\n  (`patch: { lifecycle: implemented }`): the entries of the change and the ones of the ticket approved directly.\n  An entry with a criterion you could not verify stays approved; say which and why.\n- `validate_catalog` must show no new problems.\n- Commit only when the owner asks; the commit subject starts with the ticket key.' : '- Implementing needs the write tools (see above).'}

## Rules

- The catalog is changed only through the tools; their checks are the point.
- Never approve anything yourself; never mark work implemented that you did not verify.
- Every feature and stream serves a goal of the product; a gap you notice is not a task by itself.
- The texts of requirements, criteria and descriptions describe the current state of the product; transition
  wording («удалён», «раньше», «бывший») belongs to git and the changelog, not to the catalog.
- Keep the primary language and the translations in step.
- The implementer never changes the plan; the planner never takes a report on trust.

${IMPLEMENTER_ROLE.replace('## The implementer', '## The implementer (the role in the brief)')}

${REPORT_FORM}
`;
}

/** SKILL.md for Claude Code / Cursor: frontmatter, a generated-file note, the skill */
export function skillFile(version: string): string {
  return `---
name: ${SKILL_NAME}
description: ${JSON.stringify(SKILL_DESCRIPTION)}
---

<!-- Generated by Product Creator ${version}. Do not edit: run \`product-creator skill --out <this file>\` to update it. -->

${skillText('write')}`;
}

/** Short form for the server instructions: the flow in one paragraph and where the skill is */
export const SKILL_SUMMARY =
  `Work by the Product Creator flow: get_project (goals, languages, checks) → plan (validate_plan, apply_plan; a change for approved or implemented entries; read the size verdict: at no-go split the plan, never hand it over another way) → try the plan on a copy → wait for the owner's approval (never approve yourself) → hand the work over: prompt "${IMPLEMENT_PROMPT}" gives the brief of an implementer (role, work package, report form) → the implementer checks the proof at both ends of the brief before any code, codes, runs the automatic checks (every verify of the checklist, the project checks), reports their results, never changes the plan → accept the report (review the entries in links_check: agent with the prompt check_links) → implement_change. Link check: set links_check: auto on every feature and object where it can work, keep agent only where links_check_unavailable gives a reason or where the calls go through channels that are not followed (IPC, MCP tool calls, events), and name the reason to the owner; the implementer reports the code_call_* and code_field_* problems under Gaps of the plan. Read the full skill first: prompt "${SKILL_NAME}" or resource ${SKILL_URI}.`;

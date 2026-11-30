import type { WorkPackage } from '@pc/core/spec/work';

/**
 * The skill of Product Creator for agents (PRODUCTCREATOR-61, mcp.skill.serve): the PC flow step by step, its
 * rules and the tools of each step. One source: the MCP server serves it as a prompt and a resource, the server
 * instructions point to it, and `product-creator skill --out` writes it as SKILL.md. It is versioned with the app.
 *
 * Two roles (PRODUCTCREATOR-63): the planner plans with the owner and hands the work over; the implementer gets
 * a brief (the prompt `implement`: the role, the work package, the report form) and works from it only.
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

/** What the implementer does and must not do (PRODUCTCREATOR-63, mcp.skill.serve R6) */
export const IMPLEMENTER_ROLE = `## The implementer

You build an approved change. Everything you need is in the brief; the plan was made and approved without you,
and you do not talk to the product owner.

1. Work from the brief only: the work package in the brief is the plan. Read the code places it names and whatever
   code you need around them. To read more of the catalog use the read tools only
   (${READ_TOOLS.map((t) => `\`${t}\``).join(', ')}).
2. Write the code, the tests and the documentation the work needs (the docs folder of the project), and keep
   the translations of the texts you add or change in every language of the project.
3. Run **every** \`verify\` of the checklist and the project checks. A \`verify\` must really check its
   criterion; if it does not, say so in the report. Never claim a check you did not run.
4. Report in the report form (below) and stop.

**Never change the plan or the catalog**: no \`apply_plan\`, \`update_catalog_entry\`, \`set_change_lifecycle\`
or \`implement_change\`, and no edits of the catalog files by hand. When the plan has a gap (a requirement you
cannot satisfy as written, a missing criterion, a \`verify\` that does not really check its criterion), do not
fix the plan: report it as a gap. The planner decides. Do not commit, push or change versions.`;

/** The fixed form of the report of an implementer (PRODUCTCREATOR-63, mcp.skill.serve R8) */
export const REPORT_FORM = `## The report form

The report of the implementer has exactly these parts:

1. **Checklist**: for every acceptance criterion of the checklist: the entry, the id, the \`verify\` command
   that was run, PASS or FAIL, and an excerpt of its output (test names and counts).
2. **Project checks**: the checks of the project (typecheck, lint, tests with counts per package, docs) with
   their results.
3. **Not verified**: what could not be verified, and why.
4. **Gaps of the plan**: what in the plan was unclear, contradictory, missing or not checkable as written.
5. **Files changed**: one line per file with what changed.`;

/** The parts of the report, in order (the tests and the planner check a report by them) */
export const REPORT_PARTS = ['Checklist', 'Project checks', 'Not verified', 'Gaps of the plan', 'Files changed'] as const;

/**
 * The brief of an implementer (PRODUCTCREATOR-63, mcp.skill.serve R7): the role, the report form, the work and
 * the work package, as one text to start a new agent with.
 */
export function implementBrief(pkg: WorkPackage, project: { slug: string; name: string }): string {
  const target = 'change' in pkg.target ? `change ${pkg.target.change}` : `feature ${pkg.target.feature}`;
  const goals = pkg.context.goals.map((g) => `${g.id} ${g.name}`.trim()).join(', ');
  const update = [
    pkg.update.docs ? `the documentation in \`${pkg.update.docs}\` (user and developer guides)` : 'the documentation of the project',
    `the translations of the texts you add or change (languages: ${pkg.update.languages.join(', ')})`,
  ];
  const checklist = pkg.checklist.length
    ? pkg.checklist.map((c) => `- ${c.entry} ${c.id}: ${c.text}\n  verify: ${c.verify ? `\`${c.verify}\`` : 'none (report it as a gap)'}`).join('\n')
    : '- (no acceptance criteria: report it as a gap)';
  return `# Brief: implement the ${target} of ${project.name}

You are the **implementer** of the ${target} "${pkg.name}" (${pkg.lifecycle}) of the product ${project.name}
(MCP project \`${project.slug}\`).

${IMPLEMENTER_ROLE}

${REPORT_FORM}

## The work

${pkg.name}${pkg.description ? `\n\n${pkg.description}` : ''}

- Tickets: ${pkg.tickets.join(', ') || 'none'}${goals ? `\n- Goals: ${goals}` : ''}
- Besides the code, update: ${update.join('; ')}.

Checklist (run every verify):

${checklist}

## The work package

As \`get_work_package\` returns it: per entry only what the work adds, changes or removes, the context it
touches (objects, calls, code places, goals), the issues and the checklist.

\`\`\`json
${JSON.stringify(pkg, null, 2)}
\`\`\`
`;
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
  approval (3), hands the work over with a brief (4), accepts the report by the checklist (7) and implements
  the change (8).
- The **implementer** is a fresh agent that gets the brief: it works from the brief only, writes the code (5),
  runs every verify and reports in the report form (6). It never changes the plan: a gap goes back to the
  planner.

Both roles in one agent are only for a client that cannot start sub-agents: that agent plays them in turn, and
still works from the brief in steps 5 and 6.

## 1. Configure yourself (every session)

1. \`list_projects\`, then \`get_project\` for the project you work on. Note:
   - **goals** (G1, G2, …): every feature and stream must serve at least one;
   - **languages**: the first is primary; keep the translations of the others when you change texts
     (\`update_catalog_entry\` with \`i18n\`);
   - **checks**: \`mode\` advisory (the default: design problems are reported one level milder) or strict, and
     per-code overrides;
   - **tracker**: ticket keys of entries (\`tickets\`) link there.
2. \`validate_catalog\`: know the problems that exist before you start, so you do not take them for yours.
${write ? '' : `\n${READ_ONLY}\n`}
## 2. Plan in the catalog

- Look before you add: \`list_catalog\`, \`get_catalog_entry\`, \`find_duplicates\`, \`get_schema\`.
- New entries and changes are written as a plan: \`validate_plan\`, then \`apply_plan\` with the same changes.
  A plan that adds errors is rejected with the issues; fix the plan, never the checks.
- Entries that are **approved or implemented** are not edited directly: plan into a **change**
  (\`apply_plan\` with \`change\`: the ticket key). New entries of the same ticket go into the change too, so the
  owner approves the whole ticket with one button.
- Every feature: description, requirements (R1…), acceptance criteria (A1…) that cover them, each with a
  \`verify\` command that really checks it; \`goals\`; \`objects\` it reads or writes; \`tickets\`; \`source_file\`
  and \`code_refs\` where the code will be.
- **A \`verify\` is a command that runs now** or will run once the code exists: a test filter
  (\`pnpm --filter <pkg> test <name>\`), a script, a smoke run; it may build the app first. A placeholder or a
  description is not a verify. Settle verify commands while planning: after approval, changing them changes an
  approved entry, which is a change like any other and needs a new approval. A criterion about a screen gets a UI
  or smoke check; put smoke scripts in the repository (e.g. \`apps/<app>/scripts/\`) so the verify can name them.
- To round-trip an entry, send \`get_catalog_entry\`'s \`entry\` back as \`data\` (an existing entry needs no
  \`component\`; \`created\` / \`updated\` may stay, the storage sets them).
- Write the texts in the primary language and the translations of the other languages.

## 3. Wait for the approval

Show the owner what you planned (the change, or the draft entries) and stop. **Never approve a change, a
feature or any entry yourself** (\`set_change_lifecycle\` approved, lifecycle: approved): approval is the decision
of the product owner, made in the app (*Approve* buttons) or explicitly in the conversation.

## 4. Hand the work over (planner)

- The prompt \`${IMPLEMENT_PROMPT}\` with the change (or a feature) gives the **brief** of the implementer: the
  implementer role, the work package and the report form, in one message.
- **Start the implementer as a sub-agent whenever your client can start one.** The owner working by this flow is
  the request to do so: do not ask again. Give it the brief as it is and add only what the package cannot know
  (e.g. how to reach the MCP server).
- If your client lets you choose the model of a sub-agent, choose a cheaper model than your own that can still
  do the work; if it does not, use the default model.
- Only when your client cannot start sub-agents, play both roles yourself: build from the brief (steps 5 and 6)
  as if you were a fresh agent.
- The brief is the whole hand-off: whatever the implementer needs and the package lacks belongs in the plan.

## 5. Build from the work package (implementer)

- The work package (in the brief, or \`get_work_package\` with the change): what is new or changed (decisions,
  constraints and open questions in full), the objects and calls it touches, the code places (\`source_file\`,
  \`code_refs\` with paths), the goals, the description of the change, what to update besides the code (the
  docs folder, the languages), the issues and the **checklist** of acceptance criteria with their \`verify\`
  commands. Read it before writing code.
- Entries of the ticket approved directly (no change): one \`get_work_package\` per feature; business objects,
  workflows and streams have no package, read them with \`get_catalog_entry\`. Find them with \`list_catalog\`
  (\`query\`: the ticket key).
- Write the code. When the code needs something the plan does not have, do not change the plan: report it as
  a gap of the plan, and the planner changes it (a planned change of an approved change sets it back to draft:
  the owner approves it again).

## 6. Verify and report (implementer)

- Run **every** \`verify\` of the checklist and the project checks. A criterion without \`verify\`, or whose
  \`verify\` does not really check it (a criterion about a screen needs a UI or smoke check, not a unit test of
  the core), is not done: write the test it names, or report it as a gap.
- Update the documentation the change affects (user and developer guides of the project) and the
  translations of the texts you changed.
- Report what was verified and what was not, with the output, in the report form. Never claim a check you
  did not run.

## 7. Accept the report (planner)

- Check the report against the checklist of the package: every criterion is there, with its command, PASS and
  an output excerpt; run the verifies you doubt yourself.
- A gap of the plan is the planner's: change the plan (a planned change of an approved change sets it back to
  draft: the owner approves it again) and hand the rest over again. A failed criterion goes back to the
  implementer.

## 8. Implement (planner)

${write ? '- `implement_change` writes the proposed versions of an approved change into its entries as they are (all or\n  nothing) and marks the change implemented; it does not change their lifecycle. A draft, stale or conflicting\n  change is refused with the reason: fix that, do not work around it.\n- Then set every entry whose code is done and verified to `implemented` with `update_catalog_entry`\n  (`patch: { lifecycle: implemented }`): the entries of the change and the ones of the ticket approved directly.\n  An entry with a criterion you could not verify stays approved; say which and why.\n- `validate_catalog` must show no new problems.\n- Commit only when the owner asks; the commit subject starts with the ticket key.' : '- Implementing needs the write tools (see above).'}

## Rules

- The catalog is changed only through the tools; their checks are the point.
- Never approve anything yourself; never mark work implemented that you did not verify.
- Every feature and stream serves a goal of the product; a gap you notice is not a task by itself.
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
  `Work by the Product Creator flow: get_project (goals, languages, checks) → plan (validate_plan, apply_plan; a change for approved or implemented entries) → wait for the owner's approval (never approve yourself) → hand the work over: prompt "${IMPLEMENT_PROMPT}" gives the brief of an implementer (role, work package, report form) → the implementer codes and runs every verify of the checklist, reports, never changes the plan → accept the report → implement_change. Read the full skill first: prompt "${SKILL_NAME}" or resource ${SKILL_URI}.`;

/**
 * The skill of Product Creator for agents (PRODUCTCREATOR-61, mcp.skill.serve): the PC flow step by step, its
 * rules and the tools of each step. One source: the MCP server serves it as a prompt and a resource, the server
 * instructions point to it, and `product-creator skill --out` writes it as SKILL.md. It is versioned with the app.
 */
export const SKILL_NAME = 'product-creator';
export const SKILL_URI = 'product-creator://skill';
export const SKILL_DESCRIPTION =
  'Work with a Product Creator catalog through its MCP server: plan features and changes, get them approved by the product owner, build from the work package, verify, implement. Use for any task on a project that has a product-creator.yml.';

export type SkillScope = 'read' | 'write';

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

## 1. Configure yourself (every session)

1. \`list_projects\`, then \`get_project\` for the project you work on. Note:
   - **goals** (G1, G2, …): every feature and stream must serve at least one;
   - **languages**: the first is primary; keep the translations of the others when you change texts
     (\`update_catalog_entry\` with \`i18n\`);
   - **checks**: advisory (problems are reported one level milder) or strict;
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
  \`verify\` command that really checks it; \`goals\`; \`objects\` it reads or writes; \`tickets\`.
- Write the texts in the primary language and the translations of the other languages.

## 3. Wait for the approval

Show the owner what you planned (the change, or the draft entries) and stop. **Never approve a change, a
feature or any entry yourself** (\`set_change_lifecycle\` approved, lifecycle: approved): approval is the decision
of the product owner, made in the app (*Approve* buttons) or explicitly in the conversation.

## 4. Build from the work package

- \`get_work_package\` with the change (or the feature): what is new or changed, the objects and calls it
  touches, the code places (\`source_file\`, \`code_refs\` with paths), the goals, the issues and the
  **checklist** of acceptance criteria with their \`verify\` commands. Read it before writing code.
- Write the code. When the code needs something the plan does not have, change the plan first (a planned
  change of an approved change sets it back to draft: tell the owner it needs approval again).

## 5. Verify

- Run **every** \`verify\` of the checklist and the project checks. A criterion without \`verify\`, or whose
  \`verify\` does not really check it (a criterion about a screen needs a UI or smoke check, not a unit test of
  the core), is not done: add the check or report it.
- Report what was verified and what was not, with the output. Never claim a check you did not run.

## 6. Implement

${write ? '- `implement_change` writes the approved change into its entries (all or nothing). A draft, stale or conflicting\n  change is refused with the reason: fix that, do not work around it.\n- New entries that were approved directly: set them implemented with `update_catalog_entry` (lifecycle) once the\n  code is in.\n- `validate_catalog` must show no new problems.' : '- Implementing needs the write tools (see above).'}

## Rules

- The catalog is changed only through the tools; their checks are the point.
- Never approve anything yourself; never mark work implemented that you did not verify.
- Every feature and stream serves a goal of the product; a gap you notice is not a task by itself.
- Keep the primary language and the translations in step.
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
  `Work by the Product Creator flow: get_project (goals, languages, checks) → plan (validate_plan, apply_plan; a change for approved or implemented entries) → wait for the owner's approval (never approve yourself) → get_work_package → code → run every verify of its checklist → implement_change. Read the full skill first: prompt "${SKILL_NAME}" or resource ${SKILL_URI}.`;

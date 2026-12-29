import { describe, expect, it } from 'vitest';
import { IMPLEMENTER_ROLE, implementBrief, REPORT_FORM, REPORT_PARTS, SKILL_SUMMARY, skillText } from '../src/skill';
import { makePackage } from './briefCheck';

/** The skill cut into its sections by their headings (the text up to the next `## `) */
function sections(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = text.split(/\n(?=## )/);
  for (const part of parts) {
    const heading = /^## (.+)$/m.exec(part)?.[1] ?? 'top';
    out[heading] = part;
  }
  return out;
}
const STEP = {
  plan: '2. Plan in the catalog',
  approval: '3. Wait for the approval',
  handover: '4. Hand the work over (planner)',
  build: '5. Build from the work package (implementer)',
  verify: '6. Verify and report (implementer)',
  accept: '7. Accept the report (planner)',
  implement: '8. Implement (planner)',
  rules: 'Rules',
  role: 'The implementer (the role in the brief)',
  form: 'The report form',
} as const;
type Step = keyof typeof STEP;
const IMPLEMENTER_STEPS: Step[] = ['build', 'verify', 'role', 'form'];

interface Rule {
  req: string;
  step: Step;
  /** Needs write tools: only the writable variant has it */
  writeOnly?: boolean;
  re: RegExp;
}
const R = (req: string, step: Step, re: RegExp, writeOnly = false): Rule => ({ req, step, re, writeOnly });

/** The rules of the planner part, each at its step (PRODUCTCREATOR-19-skill; mcp.flow.plan R3 to R5, mcp.flow.accept R2 to R5, mcp.skill.serve R11 for the planner) */
const PLANNER_RULES: Rule[] = [
  R('plan R3', 'plan', /returns? `size`: its `verdict` is go, warn or\s+no-go, and `parts` lists each part over a limit/),
  R('plan R3', 'plan', /\*\*warn\*\*: split the work into smaller changes, or tell the owner about it before the approval/),
  R('plan R3', 'plan', /\*\*no-go\*\*: the work cannot be handed over: the prompt `implement` and `get_work_package` return only the\s+report\. Split the plan into smaller changes or entries/),
  R('plan R3', 'plan', /Never hand the work over another way \(a brief of your\s+own, `get_change`, files\), and never edit the limits: only the owner changes them/),
  R('plan R6', 'plan', /\*\*Close the approval gaps\.\*\*[\s\S]+?`approval_gaps` apart from `introduced`[\s\S]+?Close them before you show the change to the owner, or\s+name each gap you leave and why/),
  R('plan R4', 'plan', /\*\*Try the plan before the approval\*\*, on a copy of the project, never on the real catalog/),
  R('plan R4', 'plan', /run every check the plan adds or tightens \(each new or changed `verify`\); where the code it needs does not exist\s+yet, run its nearest equivalent/),
  R('plan R4', 'plan', /a check of output \(a file, a document, a screen\) also in another folder\s+and in another language and sort order than your own/),
  R('plan R4', 'plan', /run the checks that read the catalog \(lint, spec, generated documents\) with the change in it/),
  R('plan R4', 'plan', /put what you find into the plan, and keep a list of what you could not try/),
  R('plan R4', 'approval', /the findings of the trial, what you could not\s+try/),
  R('accept R2', 'plan', /and again on a\s+second copy where the change is \*\*implemented\*\* \(the proposed versions written into the entries, the drafts as\s+approved\), not\s+only written/),
  R('accept R2', 'plan', /Criteria name boundary examples: a case at the edge where the rule applies, and one where it must \*\*not\*\* apply/),
  R('accept R2', 'plan', /A new screen: the plan has the user path \(each step a person takes\) and the place of each step in the menu/),
  R('accept R2', 'approval', /for a new screen, the user path with the place of each step in the menu/),
  R('accept R3', 'handover', /Large work goes in stages: hand over one stage, accept its report \(step 7\), then the next/),
  R('accept R3', 'handover', /A new implementer that takes over after a stop \(step 7\) gets the state report as a file/),
  R('accept R3', 'handover', /Known defects go to a \*\*new\*\* implementer \(after two rejected reports, or in a later change\) as criteria added to\s+the plan with `apply_plan`, with the full package of each feature they concern/, true),
  R('accept R3', 'accept', /After two rejected reports of one implementer, stop the work and ask that implementer for a short state report/),
  R('accept R4', 'accept', /The detailed checks are yours, not the implementer's: break each new check of a requirement once \(undo the code\s+it guards, see the check fail, restore the code\); run the verifies you doubt yourself, each with a time limit/),
  R('accept R3', 'handover', /The message besides the brief is short and repeats none of the rules of the brief or the plan/),
  R('accept R4', 'accept', /Visual work \(documents, screens\): look at the result yourself, on real data of every variant, before you rely on\s+the checks/),
  R('plan R7', 'plan', /Before adding or renaming a feature, compare its action and its split with the\s+similar entities in `get_feature_matrix`\. A difference is a question: explain it to the owner or correct the plan\s+before the approval\. Never add a feature only to fill an empty cell/),
  R('accept R5', 'plan', /give every program you start a time limit, so that it ends also on an error \(here and in step 7\), and close the\s+session of a script that uses MCP/),
  R('accept R5', 'accept', /run the verifies you doubt yourself, each with a time limit/),
  R('plan R5', 'plan', /Compare each new requirement with the requirements of the other features for the same screen, document or file\s+\(`list_catalog`, `get_catalog_entry`\)\. Resolve each contradiction in the plan before the approval, and write into\s+the criteria what must \*\*not\*\* appear there/),
  R('accept R7', 'accept', /\*\*Record the usage\.\*\* Record the tokens your client reported for your own planning on the change with `record_usage`[\s\S]+?`role`\s+planner[\s\S]+?After each run of a sub-agent, record the tokens your client reported for that run[\s\S]+?implementer or reviewer[\s\S]+?When several models are reported for one run, record each model separately[\s\S]+?When your client reports nothing, nothing is recorded/, true),
  R('accept R8', 'accept', /`record_usage`[\s\S]+?`sent_bytes` the bytes you handed over \(the cover letter\s+and the brief\), `received_bytes` the bytes of the report you got back/, true),
  R('serve R11', 'handover', /starts with its size, its number of entries and criteria and a code, and ends with a line with the same code: the\s+implementer checks them before any code/),
  R('serve R11', 'handover', /Give it the brief whole, as the prompt returned it \(best as a file:\s+never retyped, shortened or summarised\)/),
  R('serve R11', 'accept', /The report starts with the line `Brief proof: size=… entries=… criteria=… code=…`\. Take the report only if that line\s+is the first line of the brief/),
  R('serve R12', 'plan', /\*\*Describe the current state\.\*\* The texts of requirements, criteria and descriptions describe the product as it\s+is, not how it changes: no transition wording/),
  R('serve R12', 'plan', /What a change removes simply stops being mentioned; history lives in git and the\s+changelog/),
  R('serve R12', 'rules', /The texts of requirements, criteria and descriptions describe the current state of the product; transition/),
  R('serve R12', 'rules', /belongs to git and the changelog, not to the catalog/),
];

/** The rules of the implementer (the brief): the role and the report form */
const ROLE_RULES: { req: string; re: RegExp }[] = [
  { req: 'serve R11', re: /\*\*Check that you have all of the brief, before any code\.\*\*/ },
  { req: 'serve R11', re: /\*\*stop\*\*: write no code, and\s+report what differs/ },
  { req: 'serve R11', re: /check it with `wc -c`\s+before\s+you use it/ },
  { req: 'serve R11', re: /The check proves that the file is complete, not that you read it:\s+read all of the file as well, in parts, to its last line, and make sure the tool did not cut long lines\. The\s+package is one very long line: read it in pieces/ },
  { req: 'accept R5', re: /Give every program you start a time limit, so that it ends also on an error\. A script that uses MCP closes\s+its session/ },
];

const write = skillText('write');
const read = skillText('read');
const secs = { write: sections(write), read: sections(read) };

describe('the rules of the skill are at their steps (PRODUCTCREATOR-19-skill, mcp.flow.plan R3 to R5, mcp.flow.accept R2 to R5)', () => {
  for (const variant of ['write', 'read'] as const) {
    describe(`the ${variant === 'write' ? 'writable' : 'read-only'} variant`, () => {
      const s = secs[variant];
      it('has every planner rule in the section of its step, and only there; a write rule only in the writable one', () => {
        for (const rule of PLANNER_RULES) {
          const here = s[STEP[rule.step]];
          expect(here, STEP[rule.step]).toBeDefined();
          const wanted = variant === 'write' || !rule.writeOnly;
          expect(rule.re.test(here ?? ''), `${rule.req} at ${rule.step}: ${rule.re.source.slice(0, 50)}`).toBe(wanted);
          // not at any other step, not in the implementer part
          for (const other of Object.keys(STEP) as Step[]) {
            if (other === rule.step) continue;
            expect(rule.re.test(s[STEP[other]] ?? ''), `${rule.req} must not be at ${other}`).toBe(false);
          }
        }
      });

      it('mcp.flow.plan A3, A4; mcp.flow.accept A2: the implementer part (steps 5 and 6, the role, the report form) has none of the planner rules', () => {
        const implementerPart = IMPLEMENTER_STEPS.map((st) => s[STEP[st]]).join('\n');
        for (const rule of PLANNER_RULES.filter((r) => r.req === 'plan R3' || r.req === 'plan R4' || r.req === 'accept R2' || r.req === 'accept R3' || r.req === 'plan R5')) expect(rule.re.test(implementerPart), `${rule.req}: ${rule.re.source.slice(0, 40)}`).toBe(false);
        // and not the words of those rules
        for (const word of [/no-go/, /boundary example/, /stages/, /user path/, /nearest equivalent/, /another language and sort order/, /Compare each new requirement/, /two rejected reports/i, /added to\s+the plan/, /size report/, /the limits/]) expect(word.test(implementerPart), String(word)).toBe(false);
      });

      it('mcp.flow.plan A3: the verdicts, what is forbidden at no-go and the trial before the approval are in the planning step', () => {
        const plan = s[STEP.plan] ?? '';
        for (const word of ['go, warn or', '**warn**', '**no-go**', 'never edit the limits', 'a brief of your', '`get_change`', 'Try the plan before the approval']) expect(plan).toContain(word);
        // the report is the one the tools return
        for (const field of ['verdict', 'parts', 'what', 'size', 'warn', 'block', 'advice']) expect(plan).toContain(`\`${field}\``);
        if (variant === 'read') {
          // validate_plan only: no apply_plan in the size rule, the trial or the hand-over
          const size = /- \*\*Read the size report\.\*\*[\s\S]+?(?=\n- Entries that are)/.exec(plan)?.[0] ?? '';
          expect(size).toContain('`validate_plan` with `change` returns `size`');
          expect(size).not.toMatch(/apply_plan/);
        } else {
          expect(plan).toContain('`validate_plan` and `apply_plan` with `change` return `size`');
        }
      });

      it('has the two rules of the planner that the brief also has (mcp.flow.accept R4, R5), and the rest of the old rules still', () => {
        expect(s[STEP.accept]).toContain('each with a time limit');
        for (const old of [/Start the implementer as a sub-agent whenever your client can start one/, /Both roles in one agent are only for a client that cannot start sub-agents/, /serves a goal/]) expect(old.test(variant === 'write' ? write : read)).toBe(true);
      });
    });
  }

  it('the read-only variant never tells an agent to use a write tool (the tools are named only where they are forbidden)', () => {
    const body = Object.entries(secs.read)
      .filter(([heading]) => heading !== STEP.role && heading !== STEP.approval)
      .map(([, text]) => text)
      .join('\n');
    expect(body).not.toMatch(/apply_plan|update_catalog_entry|implement_change|create_catalog_entry/);
    expect(read).not.toContain('Known defects');
    // the writable variant keeps its rule and its tools
    expect(write).toContain('Known defects');
    expect(write).toContain('`update_catalog_entry` with `i18n`');
    // the same text where both variants agree: the roles and the report form
    expect(secs.read[STEP.role]).toBe(secs.write[STEP.role]);
    expect(secs.read[STEP.form]).toBe(secs.write[STEP.form]);
  });

  it('mcp.skill.serve A11, mcp.flow.accept A3: the implementer part (the brief) has the rules to check the brief, to run the automatic checks, for time limits and sessions', () => {
    const brief = implementBrief(makePackage({ entries: 1, criteria: 1 }), { slug: 'shop', name: 'Shop' });
    for (const { req, re } of ROLE_RULES) {
      expect(re.test(IMPLEMENTER_ROLE), `${req}: ${re.source.slice(0, 40)}`).toBe(true);
      expect(re.test(brief), `${req} in the brief`).toBe(true);
      expect(re.test(secs.write[STEP.role] ?? ''), `${req} in the skill`).toBe(true);
      expect(re.test(secs.read[STEP.role] ?? ''), `${req} in the read-only skill`).toBe(true);
    }
    // each in the step of the role where it belongs: the check is step 1, the others are in the step that runs the verifies
    const steps = IMPLEMENTER_ROLE.split(/\n(?=\d\. )/);
    const stepOf = (re: RegExp) => steps.findIndex((t) => re.test(t));
    expect(stepOf(ROLE_RULES[0]?.re ?? /x/)).toBe(1);
    expect(steps[1]).toMatch(/Brief proof:/);
    for (const rule of ROLE_RULES.filter((r) => r.req === 'accept R5')) expect(stepOf(rule.re), rule.req).toBe(4);
    // the proof of the brief is the first thing: before the work and before any code
    expect(IMPLEMENTER_ROLE.indexOf('Check that you have all of the brief')).toBeLessThan(IMPLEMENTER_ROLE.indexOf('Work from the brief only'));
  });

  it('the report form asks for the line with the code and the counts and for the five parts', () => {
    expect(REPORT_FORM).toMatch(/starts with one line, made from your own check of the brief/);
    expect(REPORT_FORM).toContain('`Brief proof: size=<n> entries=<n> criteria=<n> code=<code>`');
    expect(REPORT_FORM).toMatch(/does not accept a report without this line, or with other values than the brief states/);
    expect(REPORT_PARTS).toEqual(['Checklist', 'Project checks', 'Not verified', 'Gaps of the plan', 'Files changed']);
    let at = REPORT_FORM.indexOf('Brief proof');
    REPORT_PARTS.forEach((part, i) => {
      const found = REPORT_FORM.indexOf(`${i + 1}. **${part}**`);
      expect(found, part).toBeGreaterThan(at);
      at = found;
    });
    expect(REPORT_FORM).toMatch(/\*\*Checklist\*\*: [^]*?PASS or FAIL; for a FAIL the last lines of its output/);
    // mcp.flow.accept A1, A3: no broken checks and nothing looked at; the implementer part has no such words
    for (const text of [REPORT_FORM, IMPLEMENTER_ROLE]) {
      expect(text).not.toMatch(/broken|break each|undo|undid|looked at|look at|visual/i);
    }
    expect(IMPLEMENTER_ROLE).toMatch(/the automatic checks\) and report\s+their\s+results/);
    expect(IMPLEMENTER_ROLE).toMatch(/forbids|Never change the plan or the catalog/);
    // mcp.flow.accept A2: the hand-over step: the message besides the brief repeats none of its rules, in both variants
    for (const v of ['write', 'read'] as const) expect(secs[v][STEP.handover]).toMatch(/The message besides the brief is short and repeats none of the rules/);
    expect(REPORT_FORM).not.toMatch(/\bmodel\b/i);
    expect(IMPLEMENTER_ROLE).not.toMatch(/\bmodel\b/i);
  });

  it('old sentences agree with the new rules: the brief is not "the whole hand-off" without its files; a failed report goes back, twice at most', () => {
    expect(write).not.toContain('The brief is the whole hand-off');
    expect(write).toContain('The brief, with those files, is the whole hand-off');
    expect(write).not.toMatch(/Give it the brief as it is and add only/);
    expect(write).not.toMatch(/write a short state report/);
    expect(IMPLEMENTER_ROLE).toMatch(/Work from the brief only \(and the files handed over with it\)/);
  });

  it('meaning of the hand-over rules: who gives the state report, no extra limit on stages, what goes back and what changes the plan', () => {
    for (const variant of ['write', 'read'] as const) {
      const s = secs[variant];
      const accept = s[STEP.accept] ?? '';
      const hand = s[STEP.handover] ?? '';
      // the stopped implementer gives the state report; the planner checks it; it writes one only when the implementer cannot
      expect(accept).toMatch(/stop the work and ask that implementer for a short state report \(what\s+is done and verified, what fails and why, what it tried\)/);
      expect(accept).toMatch(/Check it: never take a report on trust\. If it cannot\s+answer, write the state report yourself from what you checked, and say so in it/);
      expect(accept).not.toMatch(/stop it, write a short state report/);
      // a failed criterion goes back to the same implementer without a change of the plan or an approval
      expect(accept).toMatch(/An existing criterion failed, or the work breaks a requirement that the plan already has: the report goes back to\s+the same implementer\. The plan does not change, and no approval is needed/);
      // only a gap of the plan changes the plan
      expect(accept).toMatch(/The plan lacks something[^]*?gap of the plan[^]*?Change the plan[^]*?the owner approves it again/);
      // stages: no demand for a separate change, no partial implement
      expect(hand).toMatch(/Large work goes in stages: hand over one stage, accept its report \(step 7\), then the next\./);
      expect(hand).not.toMatch(/change of its own|separate change|one change per/i);
      expect(hand).not.toMatch(/implement_change/);
      // the implementer part does not forbid giving a state report, and has no planner rule
      expect(IMPLEMENTER_ROLE).toMatch(/If the planner asks you for a short state report instead[^]*?give it/);
      expect(IMPLEMENTER_ROLE).not.toMatch(/never take a report on trust|two rejected/i);
    }
    // known defects: a new implementer, added criteria only where none covers the defect, a new approval; writable only
    const hand = secs.write[STEP.handover] ?? '';
    expect(hand).toMatch(/go to a \*\*new\*\* implementer/);
    expect(hand).toMatch(/Where a\s+criterion in the package of the new implementer already covers a defect, add none: name the defect and that\s+criterion in the state report/);
    expect(hand).toMatch(/set it back to draft: the owner approves it\s+again/);
    // the read-only variant points to no rule that is not there: every "(step N)" it gives has that text, and no full packages
    const readHand = secs.read[STEP.handover] ?? '';
    expect(readHand).not.toMatch(/full package|Known defects|apply_plan|criteria added/);
    expect(readHand).toMatch(/gets the state report as a file/);
    expect(secs.read[STEP.handover]).toContain('(a state report), each with its size in bytes');
    expect(secs.read[STEP.accept]).toMatch(/ask that implementer for a short state report/);
  });

  it('the short summary names the verdict rule and the proof, and points to the skill', () => {
    expect(SKILL_SUMMARY).toMatch(/at no-go split the plan, never hand it over another way/);
    expect(SKILL_SUMMARY).toMatch(/checks the proof at both ends of the brief before any code/);
    expect(SKILL_SUMMARY.length).toBeLessThan(1300);
  });

  it('mcp.flow.economize A1 to A3 (PRODUCTCREATOR-77): token-economy rules in the role, the brief, and steps 4 to 6', () => {
    const brief = implementBrief(makePackage({ entries: 1, criteria: 1 }), { slug: 'shop', name: 'Shop' });
    const batch = /Batch independent tool calls[\s\S]*?read 4–8 independent files per turn[\s\S]*?at most 35 turns/;
    const batchWrite = /Write or edit 3–5 independent files per turn|write or edit 3–5 independent files per turn/;
    const dependent = /Calls that need the result\s+of a previous call stay sequential|Calls that need\s+the result of a previous call stay sequential/;
    const largeFile = /Do not read a file longer than 200 lines in full[\s\S]*?at most 120 lines[\s\S]*?grep -n[\s\S]*?200 lines or fewer may be read in full/;
    const compact = /Keep command stdout compact[\s\S]*?tail[\s\S]*?targeted\s+unit tests[\s\S]*?type-check, lint and test suite once at the end[\s\S]*?Skip live end-to-end checks[\s\S]*?Not verified[\s\S]*?Project checks that run without a live\s+stack are not skipped/;

    for (const text of [IMPLEMENTER_ROLE, brief, secs.write[STEP.role] ?? '', secs.read[STEP.role] ?? '']) {
      expect(batch.test(text), 'batching in role/brief').toBe(true);
      expect(batchWrite.test(text), '3–5 writes in role/brief').toBe(true);
      expect(dependent.test(text), 'dependent calls stay sequential').toBe(true);
      expect(largeFile.test(text), '200-line read limit in role/brief').toBe(true);
      expect(compact.test(text), 'compact verify in role/brief').toBe(true);
    }

    for (const variant of ['write', 'read'] as const) {
      const s = secs[variant];
      expect(s[STEP.handover]).toMatch(/The brief carries the \*\*token-economy rules\*\* of the implementer role \(batch independent tool calls, limited reading\s+of large files, compact command output and a single final run of the project checks\)/);
      expect(s[STEP.build]).toMatch(/Batch independent tool calls[\s\S]*?read 4–8 independent files per turn[\s\S]*?write or edit 3–5 independent files per\s+turn[\s\S]*?at most 35 turns/);
      expect(s[STEP.build]).toMatch(/Do not read a file longer than 200 lines in full[\s\S]*?at most 120 lines[\s\S]*?grep -n/);
      expect(s[STEP.verify]).toMatch(/Keep command stdout compact[\s\S]*?tail[\s\S]*?targeted unit\s+tests[\s\S]*?type-check, lint and test suite once at the end/);
      expect(s[STEP.verify]).toMatch(/Skip live end-to-end checks when no\s+live stack is running[\s\S]*?Not verified/);
      expect(s[STEP.verify]).toMatch(/Batch independent tool calls the same way as in step 5 \(target at most 35 turns\)/);
      // step 4 names the brief carries the rules; it does not repeat the numeric limits (those are in the brief)
      expect(s[STEP.handover]).not.toMatch(/4–8 independent files/);
      expect(s[STEP.handover]).not.toMatch(/200 lines/);
    }
  });
});

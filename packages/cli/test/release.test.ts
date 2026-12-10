import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// PRODUCTCREATOR-68 (release.npm.publish A2): the job `npm` of the release workflow
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
interface Step { name?: string; if?: string; run?: string; env?: Record<string, string>; uses?: string }
interface Job { needs?: string | string[]; permissions?: Record<string, string>; steps: Step[] }
const workflow = yaml.load(fs.readFileSync(path.join(repo, '.github/workflows/release.yml'), 'utf8')) as { jobs: Record<string, Job> };
const job = workflow.jobs.npm;
const index = (re: RegExp) => job.steps.findIndex((s) => re.test(s.run ?? ''));

describe('release workflow, job npm', () => {
  it('runs on the release tag after the validation, and has the id-token permission', () => {
    expect([job.needs].flat()).toContain('validate');
    expect(job.permissions?.['id-token']).toBe('write');
  });

  it('packs the package, installs the tarball into an empty folder and runs it, before it publishes', () => {
    const pack = index(/npm pack/);
    const install = index(/npm install .*\.tgz/);
    const run = index(/product-creator (skill|init)/);
    const publish = index(/npm publish/);
    expect(pack).toBeGreaterThanOrEqual(0);
    expect(install).toBeGreaterThan(pack);
    expect(run).toBeGreaterThanOrEqual(install);
    expect(publish).toBeGreaterThan(run);
  });

  it('creates every folder it passes to product-creator earlier in the run step', () => {
    const script = job.steps.find((s) => /product-creator init/.test(s.run ?? ''))?.run ?? '';
    const created = new Set<string>();
    for (const line of script.split('\n')) {
      const mk = line.match(/^\s*mkdir -p (.+)$/);
      if (mk) for (const dir of mk[1].split(/\s+/)) created.add(dir.replace(/^"|"$/g, ''));
      const call = line.match(/product-creator init\b(.*)$/);
      if (call) {
        const folders = call[1].split(/\s+/).filter((a) => a && !a.startsWith('-')).map((a) => a.replace(/^"|"$/g, ''));
        expect(folders.length).toBeGreaterThan(0);
        for (const folder of folders) {
          expect(created.has(folder), `${folder} is created before init`).toBe(true);
          expect(script).toMatch(new RegExp(`> "?${folder.replace(/[$]/g, '\\$')}/package\\.json`));
        }
      }
    }
  });

  it('publishes with --access public and --provenance, only when the token is set and the version is not on npm', () => {
    const publish = job.steps.find((s) => /npm publish/.test(s.run ?? ''));
    expect(publish?.run).toContain('--access public');
    expect(publish?.run).toContain('--provenance');
    expect(publish?.if).toContain("steps.decide.outputs.publish == 'true'");
    expect(publish?.env?.NODE_AUTH_TOKEN).toBe('${{ secrets.NPMJS_TOKEN }}');
    const decide = job.steps.find((s) => /npm view/.test(s.run ?? ''));
    expect(decide?.env?.NODE_AUTH_TOKEN).toBe('${{ secrets.NPMJS_TOKEN }}');
    // no token: a warning and the release goes on; a published version: not again
    expect(decide?.run).toMatch(/-z "\$\{NODE_AUTH_TOKEN:-\}"[\s\S]*::warning::[\s\S]*publish=false/);
    expect(decide?.run).toMatch(/npm view[\s\S]*publish=false[\s\S]*else[\s\S]*publish=true/);
  });

  it('does not make the other jobs wait for it', () => {
    for (const [id, other] of Object.entries(workflow.jobs)) {
      if (id !== 'npm') expect([other.needs ?? []].flat()).not.toContain('npm');
    }
  });
});

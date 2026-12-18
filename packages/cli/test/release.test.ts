import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';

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

  it('publishes with --access public, only when the version is not on npm, and reads no token or secret', () => {
    const publish = job.steps.find((s) => /npm publish/.test(s.run ?? ''));
    expect(publish?.run).toContain('--access public');
    expect(publish?.if).toContain("steps.decide.outputs.publish == 'true'");
    const decide = job.steps.find((s) => /npm view/.test(s.run ?? ''));
    expect(decide?.run).toMatch(/npm view[\s\S]*publish=false[\s\S]*else[\s\S]*publish=true/);
    // Trusted Publishing (OIDC): no token, no secret, no registry-url that writes a token placeholder
    const raw = fs.readFileSync(path.join(repo, '.github/workflows/release.yml'), 'utf8');
    const npmJob = raw.slice(raw.indexOf('\n  npm:'), raw.indexOf('\n  build:'));
    expect(npmJob).not.toMatch(/NODE_AUTH_TOKEN|NPMJS_TOKEN|secrets\./);
    expect(npmJob).not.toMatch(/registry-url/);
    for (const step of job.steps) expect(step.env ?? {}).not.toHaveProperty('NODE_AUTH_TOKEN');
  });

  it('makes sure npm is 11.5.1 or later before it publishes', () => {
    const ensure = index(/11\.5\.1/);
    expect(ensure).toBeGreaterThanOrEqual(0);
    expect(ensure).toBeLessThan(index(/npm publish/));
  });

  it('does not make the other jobs wait for it', () => {
    for (const [id, other] of Object.entries(workflow.jobs)) {
      if (id !== 'npm') expect([other.needs ?? []].flat()).not.toContain('npm');
    }
  });
});

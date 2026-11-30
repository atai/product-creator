import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPrintJob } from '../src/spec/document/job';
import type { ProjectModel } from '../src/project/model';
import { fixtureModel, fixtureProject, makeRoot } from './fixtures/specFixture';

let root: string;
let project: ProjectModel;
beforeEach(() => {
  root = makeRoot();
  project = fixtureProject(root);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('the job of the print window (spec.document.export, spec.document.layout)', () => {
  it('is plain data: it can be cloned to a window without Node (no function in it)', () => {
    for (const profile of ['review', 'contract', 'overview'] as const) {
      const job = buildPrintJob(project, fixtureModel(), { id: profile, name: profile, profile, language: 'en' });
      expect(() => structuredClone(job)).not.toThrow();
      expect(job.parts.parts.length).toBeGreaterThan(0);
      expect(job.doc.seeDiagramText).toContain('{n}');
    }
  });
  it('has the watermark exactly when the check has a blocker, and names the images it needs', () => {
    const contract = buildPrintJob(project, fixtureModel(), { id: 'c', name: 'c', profile: 'contract', language: 'en' });
    expect(contract.watermark).toBe(true);
    expect(contract.issues.some((i) => i.severity === 'blocker')).toBe(true);
    const review = buildPrintJob(project, fixtureModel(), { id: 'r', name: 'r', profile: 'review', language: 'en' });
    expect(review.images).toContain('../screens/shop.order.create/S1.png');
  });
});

import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readProject, toStorageEntities, PROJECT_FILE, type ProjectModel } from '../src/project/model';
import { configureStorage, getStorage, resetStorage } from '../src/storage';
import { buildDiagram, type Diagram } from '../src/diagram/build';
import type { BusinessObject, Feature, Stream, Workflow } from '../src/types';
import type { CatalogModel } from '../src/validation/model';
import logger from '../src/logger';
import { generateSpec } from '../src/spec/index';

// feature catalog.diagram.build (PRODUCTCREATOR-51)

const feature = (id: string, extra: Partial<Feature> = {}) => {
  const [bounded_context, entity, action] = id.split('.');
  return { data: { id, name: id, bounded_context, entity, action, owner: 't', lifecycle: 'implemented', ...extra } as Feature, component: 'app' };
};
const object = (id: string, extra: Partial<BusinessObject> = {}) => ({ data: { id, name: id, owner: 't', lifecycle: 'implemented', fields: [{ name: 'id', type: 'string' }], ...extra } as BusinessObject, component: 'app' });

function project(extra: Partial<ProjectModel> = {}): ProjectModel {
  return {
    id: 'p',
    slug: 'p',
    name: 'P',
    catalogRoot: 'docs/product',
    root: '/repo',
    components: [{ id: 'app', slug: 'app', name: 'App', kind: 'service', path: 'app', catalog: 'docs/product/app', emits: ['app.error.raised'] }],
    systems: [{ id: 'tracker', name: 'Tracker', consumes: ['app.error.reported'] }],
    ...extra,
  };
}

function model(parts: Partial<CatalogModel>): CatalogModel {
  return { features: [], workflows: [], objects: [], ...parts, context: { projects: [project()], exists: () => true } };
}

const edgesOf = (d: Diagram) => d.edges.map((e) => `${e.source} -${e.kind}${e.label ? `(${e.label})` : ''}-> ${e.target}`);

describe('diagram data (catalog.diagram.build)', () => {
  const stream: Stream = {
    stream: 'app.errors',
    name: 'Errors',
    goal: 'g',
    lifecycle: 'implemented',
    stages: [
      { id: 'ST1', name: 'Caught', entry_events: ['app.error.raised'], exit_events: ['app.error.reported'], features: ['app.error.report'] },
      { id: 'ST2', name: 'Tracked', entry_events: ['app.error.reported'], exit_events: ['tracker.issue.created'], performed_by: ['tracker'] },
    ],
  };
  const m = model({
    features: [
      feature('app.error.report', { emits: ['app.error.reported'], consumes: ['app.error.raised'] }),
      feature('app.update.install', { consumes: ['github.release.published'], objects: [{ id: 'settings', access: 'read' }] }),
      feature('app.settings.edit', { objects: [{ id: 'settings', access: 'write' }] }),
      feature('mcp.server.serve', { objects: [{ id: 'settings', access: 'read' }], calls: ['mcp.log.write'] }),
      feature('mcp.log.write'),
      feature('app.alone.do'),
      ...['a', 'b', 'c', 'd'].map((x) => feature(`app.${x}.show`, { objects: [{ id: 'hub', access: 'read' }] })),
    ],
    workflows: [{ data: { workflow: 'app.flow', lifecycle: 'implemented', steps: ['app.settings.edit', 'mcp.server.serve'] } as Workflow, component: 'app' }],
    objects: [object('settings', { fields: [{ name: 'relay', type: 'relay_options' }] }), object('relay_options', { kind: 'value' }), object('hub')],
    streams: [{ data: stream, component: 'app' }],
  });

  it('A2 (R2): events between features, services, systems and stream stages, dangling ends', () => {
    const d = buildDiagram(m, 'events');
    expect(edgesOf(d)).toEqual(
      expect.arrayContaining([
        'service:app -event(app.error.raised)-> feature:app.error.report',
        'service:app -event(app.error.raised)-> stage:app.errors/ST1',
        'feature:app.error.report -event(app.error.reported)-> system:tracker',
        'feature:app.error.report -event(app.error.reported)-> stage:app.errors/ST2',
        'stage:app.errors/ST1 -next(app.error.reported)-> stage:app.errors/ST2',
        'stage:app.errors/ST1 -work-> feature:app.error.report',
        'stage:app.errors/ST2 -work-> system:tracker',
        'event:github.release.published -event(github.release.published)-> feature:app.update.install',
      ])
    );
    expect(d.nodes.find((n) => n.id === 'event:github.release.published')?.dangling).toBe('no_emitter');
    expect(d.nodes.find((n) => n.id === 'stage:app.errors/ST2')).toMatchObject({ stream: 'app.errors', order: 1, members: ['tracker'] });
  });

  it('A3 (R3): data through objects; values folded into their entity; hubs folded with a count', () => {
    const d = buildDiagram(m, 'data', { hubThreshold: 3 });
    expect(edgesOf(d)).toEqual(['object:settings -read-> feature:app.update.install', 'object:settings -read-> feature:mcp.server.serve', 'feature:app.settings.edit -write-> object:settings']);
    expect(d.nodes.find((n) => n.id === 'object:settings')?.members).toEqual(['relay_options']);
    expect(d.nodes.some((n) => n.id === 'object:relay_options')).toBe(false);
    expect(d.nodes.find((n) => n.id === 'hub:hub')).toMatchObject({ kind: 'hub', count: 4 });
    const expanded = buildDiagram(m, 'data', { hubThreshold: 3, expand: ['hub'] });
    expect(edgesOf(expanded)).toContain('object:hub -read-> feature:app.a.show');
    expect(buildDiagram(m, 'data', { hubThreshold: 3, focus: 'object:hub' }).nodes.map((n) => n.id)).toEqual(['feature:app.a.show', 'feature:app.b.show', 'feature:app.c.show', 'feature:app.d.show', 'object:hub']);
  });

  it('calls mode: calls and consecutive workflow steps', () => {
    expect(edgesOf(buildDiagram(m, 'calls'))).toEqual(['feature:mcp.server.serve -calls-> feature:mcp.log.write', 'feature:app.settings.edit -step(app.flow)-> feature:mcp.server.serve']);
  });

  it('A4 (R4): an isolated feature is in the unlinked part, never a node', () => {
    for (const mode of ['events', 'data', 'calls'] as const) {
      const d = buildDiagram(m, mode);
      expect(d.unlinked.map((u) => `${u.code}:${u.id}`)).toContain('feature_unlinked:app.alone.do');
      expect(d.nodes.some((n) => n.ref === 'app.alone.do')).toBe(false);
      expect(d.notShown).toBeGreaterThan(0);
    }
  });

  it('A1 (R1, R5): stable output; filters and focus reduce the nodes; issues are attached', () => {
    expect(JSON.stringify(buildDiagram(m, 'events'))).toBe(JSON.stringify(buildDiagram(m, 'events')));
    const all = buildDiagram(m, 'events');
    const focused = buildDiagram(m, 'events', { focus: 'system:tracker' });
    expect(focused.nodes.map((n) => n.id)).toEqual(['feature:app.error.report', 'stage:app.errors/ST2', 'system:tracker']);
    expect(focused.nodes.length).toBeLessThan(all.nodes.length);
    expect(buildDiagram(m, 'calls', { bounded_context: 'mcp' }).edges.map((e) => e.kind)).toEqual(['calls']);
    const withIssue = buildDiagram(m, 'events', { issues: [{ severity: 'warning', check: 'design', code: 'event_not_emitted', kind: 'feature', id: 'app.update.install', message: 'x' }] });
    expect(withIssue.nodes.find((n) => n.id === 'feature:app.update.install')?.issues).toEqual([{ code: 'event_not_emitted', severity: 'warning', message: 'x' }]);
  });
});

// The acceptance names the data of this repository: build from its own catalog (dogfooding)
describe('diagram of this repository', () => {
  let snapshot: CatalogModel;
  let repo: ProjectModel;
  beforeAll(async () => {
    repo = readProject(path.resolve(__dirname, '../../..')) as ProjectModel;
    for (const t of logger.transports) t.silent = true;
    await resetStorage();
    configureStorage({ manifest: { ...toStorageEntities([repo]), source: PROJECT_FILE }, watch: false });
    snapshot = (await getStorage()).modelSnapshot();
  });
  afterAll(async () => {
    await resetStorage();
  });

  it('events: the error stream from the desktop service to GlitchTip', () => {
    const edges = edgesOf(buildDiagram(snapshot, 'events'));
    expect(edges).toContain('service:desktop -event(app.error.raised)-> stage:app.error_lifecycle/ST1');
    expect(edges).toContain('feature:app.error.report -event(app.error.reported)-> system:glitchtip');
  });

  it('data: app settings flow to the MCP server; the feature object is a folded hub', () => {
    const d = buildDiagram(snapshot, 'data');
    expect(edgesOf(d)).toEqual(expect.arrayContaining(['feature:app.settings.edit -write-> object:mcp_settings', 'object:mcp_settings -read-> feature:mcp.server.serve']));
    expect(d.nodes.find((n) => n.id === 'hub:feature')?.kind).toBe('hub');
  });

  // spec.diagram.render (PRODUCTCREATOR-51)
  it('A1 (R1, R2): the ru spec draws the error stream as Mermaid with Russian names', () => {
    const ru = generateSpec(repo, snapshot, { languages: ['ru'] }).files['ru/spec.md'];
    expect(ru).toContain('### События и потоки');
    expect(ru).toContain('```mermaid');
    expect(ru).toContain('subgraph s1["От ошибки до исправленного релиза"]');
    expect(ru).toContain('"ST1 Поймана и очищена"');
    expect(ru).toContain('### Движение данных');
  });

  it('A2 (R3): the agent bundle has the graph data of the events and data modes', () => {
    const files = generateSpec(repo, snapshot, { languages: ['en'] }).files;
    const events = JSON.parse(files['agent/diagrams/events.json']) as { nodes: { id: string }[]; edges: { source: string; target: string; label: string }[] };
    expect(events.edges).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'feature:app.error.report', target: 'system:glitchtip', label: 'app.error.reported' })]));
    expect(JSON.parse(files['agent/manifest.json']).entries).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'diagram', id: 'data', file: 'diagrams/data.json' })]));
  });

  it('A3 (R4): two generations give the same files', () => {
    expect(generateSpec(repo, snapshot).files).toEqual(generateSpec(repo, snapshot).files);
  }, 30_000);
});

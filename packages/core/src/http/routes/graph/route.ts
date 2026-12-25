import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { GraphNode, GraphEdge } from '../../../types';

/**
 * GET /api/graph?app=&bounded_context=&lifecycle=: features and the links between them (PRODUCTCREATOR-35):
 * calls, consecutive workflow steps and events (emits → consumes). Only edges between the returned features.
 * A feature id that several open projects define gets one node per project, the id carrying the project
 * (`<projectId>|<id>`) and the label naming it (PRODUCTCREATOR-83, catalog.project.isolate R4).
 */
export async function GET(request: Request) {
  try {
    const searchParams = new URL(request.url).searchParams;
    const appId = searchParams.get('app');
    const boundedContext = searchParams.get('bounded_context');
    const lifecycle = searchParams.get('lifecycle');

    const storage = await getStorage();
    const rows = storage.featuresWithProject();
    const names = new Map(storage.getAllProjects().map((p) => [p.id, p.name] as const));
    const projectOf = new Map(rows.map((r) => [r.feature, r.project] as const));
    const ownProject = appId ? storage.appsOfScope(appId)[0]?.projectId ?? '' : undefined;
    const features = rows
      .map((r) => r.feature)
      .filter((f) => (ownProject === undefined || projectOf.get(f) === ownProject) && (!boundedContext || f.bounded_context === boundedContext) && (!lifecycle || f.lifecycle === lifecycle));

    // one node per project for the ids that several open projects define (PRODUCTCREATOR-83)
    const namespaces = new Map<string, Set<string>>();
    for (const f of features) namespaces.set(f.id, (namespaces.get(f.id) ?? new Set()).add(projectOf.get(f) ?? ''));
    const shared = new Set([...namespaces].filter(([, set]) => set.size > 1).map(([id]) => id));
    const keyOf = (f: (typeof features)[number]) => {
      const project = projectOf.get(f) ?? '';
      return shared.has(f.id) ? `${project}|${f.id}` : f.id;
    };
    const labelOf = (f: (typeof features)[number]) => {
      const project = projectOf.get(f) ?? '';
      return shared.has(f.id) ? `${f.name} · ${names.get(project) ?? project}` : f.name;
    };

    const nodes: GraphNode[] = features.map((f) => {
      const project = projectOf.get(f);
      return {
        id: keyOf(f),
        label: labelOf(f),
        bounded_context: f.bounded_context,
        lifecycle: f.lifecycle,
        ...(shared.has(f.id) && project ? { project } : {}),
      };
    });
    const ids = new Set(nodes.map((n) => n.id));
    const keyById = new Map(features.map((f) => [f.id, keyOf(f)]));
    const edges: GraphEdge[] = [];
    const seen = new Set<string>();
    const add = (edge: GraphEdge) => {
      const key = `${edge.kind}|${edge.source}|${edge.target}|${edge.label}`;
      if (edge.source === edge.target || !ids.has(edge.source) || !ids.has(edge.target) || seen.has(key)) return;
      seen.add(key);
      edges.push(edge);
    };

    for (const f of features) for (const target of f.calls ?? []) {
      const targetKey = keyById.get(target);
      // a call resolves within the feature's own project (PRODUCTCREATOR-83)
      if (targetKey) add({ source: keyOf(f), target: targetKey, kind: 'calls', label: '' });
    }
    for (const { workflow: w, project } of storage.workflowsWithProject()) {
      const steps = Array.isArray(w.steps) ? w.steps : [];
      for (let i = 1; i < steps.length; i++) {
        // the steps of a workflow are its own project's features (PRODUCTCREATOR-83)
        const source = shared.has(steps[i - 1]) ? `${project}|${steps[i - 1]}` : keyById.get(steps[i - 1]);
        const target = shared.has(steps[i]) ? `${project}|${steps[i]}` : keyById.get(steps[i]);
        if (source && target) add({ source, target, kind: 'workflow', label: w.workflow });
      }
    }
    for (const e of storage.getEdges()) {
      const edge = e as Record<string, unknown>;
      const source = keyById.get(String(edge.source));
      const target = keyById.get(String(edge.target));
      if (source && target) add({ source, target, kind: 'event', label: String(edge.event ?? '') });
    }

    return Response.json({ nodes, edges });
  } catch (error) {
    logger.error('Failed to fetch graph', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

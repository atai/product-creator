import { getStorage } from '../../../storage';
import logger from '../../../logger';
import { buildDiagram, DIAGRAM_MODES, type DiagramMode } from '../../../diagram/build';
import type { Lifecycle } from '../../../types';

const LIFECYCLES: readonly Lifecycle[] = ['draft', 'approved', 'implemented', 'deprecated', 'removed'];

/**
 * GET /api/diagram?mode=events|data|calls&bounded_context=&app=<component id>&lifecycle=&focus=<node id>&expand=<object id>,…&stream=<id>
 * Nodes and edges of one diagram mode plus the unlinked features and objects (PRODUCTCREATOR-51,
 * catalog.diagram.build).
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const mode = (params.get('mode') ?? 'events') as DiagramMode;
    if (!DIAGRAM_MODES.includes(mode)) return Response.json({ error: `mode must be one of ${DIAGRAM_MODES.join(', ')}` }, { status: 400 });
    const lifecycle = params.get('lifecycle');
    if (lifecycle && !LIFECYCLES.includes(lifecycle as Lifecycle)) return Response.json({ error: `lifecycle must be one of ${LIFECYCLES.join(', ')}` }, { status: 400 });
    const storage = await getStorage();
    const diagram = buildDiagram(storage.modelSnapshot(), mode, {
      bounded_context: params.get('bounded_context') ?? undefined,
      component: params.get('app') ?? undefined,
      lifecycle: (lifecycle as Lifecycle | null) ?? undefined,
      focus: params.get('focus') ?? undefined,
      expand: params.get('expand')?.split(',').filter(Boolean),
      stream: params.get('stream') ?? undefined,
    });
    return Response.json(diagram);
  } catch (error) {
    logger.error('Failed to build the diagram', { error });
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

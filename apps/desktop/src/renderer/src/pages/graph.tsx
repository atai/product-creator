import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import FormHelpHint from '@/components/FormHelpHint';
import cytoscape from 'cytoscape';
import dagre from 'cytoscape-dagre';
import { LIFECYCLES, type Lifecycle, type Feature, type Stream } from '@pc/core/types';
import type { Diagram, DiagramEdge, DiagramNode, DiagramMode } from '@pc/core/diagram/build';
import { t, type MessageKey } from '@/i18n';
import UsageReport, { DEFAULT_USAGE_SORT, isUsageGroup, isUsageSortKey, isUsageView, type UsageSort } from '@/components/UsageReport';
import { patchScreen, rememberSearch, savedState, useResetScreen } from '@/screenState';

cytoscape.use(dagre);

/**
 * The catalog diagram in modes (PRODUCTCREATOR-51, catalog.diagram.show): Events and streams
 * (catalog.flow.show), Data (catalog.dataflow.show), Calls and workflows (catalog.graph.show) and Unlinked
 * (catalog.unlinked.show). Data comes from /api/diagram (catalog.diagram.build); the mode, filters, focus and
 * expanded objects are part of the URL. Click opens an entry (a folded object expands), right click focuses it.
 * The URL parameters and the zoom and position are the saved view of the screen (PRODUCTCREATOR-50).
 */
const SCREEN = '/graph';

/** Saved zoom and position of the diagram; `key` is the diagram it belongs to (mode and filters) */
interface Viewport {
  key: string;
  zoom: number;
  pan: { x: number; y: number };
}

function readViewport(value: unknown): Viewport | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<Viewport>;
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  if (typeof v.key !== 'string' || !finite(v.zoom) || !v.pan || !finite(v.pan.x) || !finite(v.pan.y)) return null;
  return { key: v.key, zoom: v.zoom, pan: { x: v.pan.x, y: v.pan.y } };
}

/**
 * Apply a saved viewport to the drawn diagram. `false`: it cannot be applied (a zoom out of range, or a position
 * where nothing of the diagram is visible), the screen goes back to its defaults.
 */
function applyViewport(cy: cytoscape.Core, viewport: Viewport): boolean {
  if (viewport.zoom < cy.minZoom() || viewport.zoom > cy.maxZoom()) return false;
  cy.viewport({ zoom: viewport.zoom, pan: viewport.pan });
  const box = cy.elements().boundingBox();
  const view = cy.extent();
  return box.x2 >= view.x1 && box.x1 <= view.x2 && box.y2 >= view.y1 && box.y1 <= view.y2;
}
type PageMode = DiagramMode | 'unlinked' | 'usage';
const MODES: { mode: PageMode; title: MessageKey }[] = [
  { mode: 'events', title: 'diagram.modeEvents' },
  { mode: 'data', title: 'diagram.modeData' },
  { mode: 'calls', title: 'diagram.modeCalls' },
  { mode: 'unlinked', title: 'diagram.modeUnlinked' },
  { mode: 'usage', title: 'diagram.modeUsage' },
];

const LIFECYCLE_COLORS: Record<Lifecycle, string> = {
  draft: '#b7791f',
  approved: '#3182ce',
  implemented: '#2f855a',
  deprecated: '#c05621',
  removed: '#718096',
};
const PROBLEM = '#c62828';

/** Node kinds: shape, fill and the legend text */
const NODE_KINDS: Record<DiagramNode['kind'], { shape: cytoscape.Css.NodeShape; color?: string; title: MessageKey }> = {
  feature: { shape: 'round-rectangle', title: 'diagram.nodeFeature' },
  workflow: { shape: 'rectangle', color: '#6b46c1', title: 'diagram.nodeWorkflow' },
  system: { shape: 'hexagon', color: '#4a5568', title: 'diagram.nodeSystem' },
  service: { shape: 'rhomboid', color: '#2c5282', title: 'diagram.nodeService' },
  stage: { shape: 'rectangle', color: '#e2e8f0', title: 'diagram.nodeStage' },
  object: { shape: 'barrel', color: '#285e61', title: 'diagram.nodeObject' },
  hub: { shape: 'barrel', color: '#81a8ab', title: 'diagram.nodeHub' },
  event: { shape: 'tag', color: '#fff5f5', title: 'diagram.nodeEvent' },
};

const EDGE_KINDS: Record<DiagramEdge['kind'], { color: string; line: 'solid' | 'dashed' | 'dotted'; arrow: boolean; width: number; title: MessageKey }> = {
  event: { color: '#dd6b20', line: 'solid', arrow: true, width: 2, title: 'diagram.edgeEvent' },
  next: { color: '#a0aec0', line: 'solid', arrow: true, width: 2, title: 'diagram.edgeNext' },
  work: { color: '#a0aec0', line: 'dotted', arrow: false, width: 2, title: 'diagram.edgeWork' },
  write: { color: '#285e61', line: 'solid', arrow: true, width: 4, title: 'diagram.edgeWrite' },
  read: { color: '#285e61', line: 'dotted', arrow: true, width: 2, title: 'diagram.edgeRead' },
  calls: { color: '#4a5568', line: 'solid', arrow: true, width: 2, title: 'diagram.edgeCalls' },
  step: { color: '#805ad5', line: 'dashed', arrow: true, width: 2, title: 'diagram.edgeStep' },
};

/** Which node and edge kinds a mode draws (its legend) */
const MODE_KINDS: Record<DiagramMode, { nodes: DiagramNode['kind'][]; edges: DiagramEdge['kind'][] }> = {
  events: { nodes: ['feature', 'workflow', 'system', 'service', 'stage', 'event'], edges: ['event', 'next', 'work'] },
  data: { nodes: ['feature', 'object', 'hub'], edges: ['write', 'read'] },
  calls: { nodes: ['feature'], edges: ['calls', 'step'] },
};

const NODE_FONT_PX = 12;
const NODE_TEXT_MAX = 150;
const NODE_PAD_X = 12;
const NODE_PAD_Y = 8;
const LINE_HEIGHT = NODE_FONT_PX * 1.25;
const GAP = 24;
const RANK_SEP = GAP * 2.5;
const EDGE_FONT_PX = 10;
/** Free line before and after an edge label: the start of the edge and the whole arrow head stay visible */
const EDGE_LABEL_MARGIN = 20;
/** Smallest zoom at which the 12px labels stay readable */
const MIN_READABLE_ZOOM = 0.9;

let measureCanvas: HTMLCanvasElement | null = null;
function context2d(font: string): CanvasRenderingContext2D | null {
  measureCanvas = measureCanvas ?? document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (ctx) ctx.font = font;
  return ctx;
}

function textWidth(text: string, font: string): number {
  const ctx = context2d(font);
  return ctx ? ctx.measureText(text).width : text.length * EDGE_FONT_PX * 0.6;
}

/** Size of a node from its label: words wrapped at NODE_TEXT_MAX, the way cytoscape wraps them, plus padding */
function nodeSize(label: string, font: string, extra = 0): { width: number; height: number } {
  const ctx = context2d(font);
  if (!ctx) return { width: NODE_TEXT_MAX + 2 * NODE_PAD_X, height: 3 * LINE_HEIGHT };
  const lines: string[] = [];
  for (const word of label.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= NODE_TEXT_MAX) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
  // +4: rounding of glyph widths between canvas measuring and cytoscape drawing; `extra` for slanted shapes
  return { width: Math.ceil(Math.min(width, NODE_TEXT_MAX) + 2 * NODE_PAD_X + 4 + extra), height: Math.ceil(lines.length * LINE_HEIGHT + 2 * NODE_PAD_Y) };
}

/** Layered layout (dagre) along the arrows with the real node sizes; an edge with a label gets enough length for it */
function layout(cy: cytoscape.Core, edgeFont: string, titleFont: string) {
  const lowest = cy.nodes().nonempty() ? Math.min(...cy.nodes().map((n) => n.height())) : 0;
  const minLen = (edge: cytoscape.EdgeSingular) => {
    const label = String(edge.data('label') ?? '');
    if (!label) return 1;
    const need = textWidth(label, edgeFont) + 2 * EDGE_LABEL_MARGIN;
    return Math.max(1, Math.ceil((need + lowest) / (RANK_SEP + lowest)));
  };
  cy.layout({ name: 'dagre', rankDir: 'TB', nodeSep: GAP, rankSep: RANK_SEP, edgeSep: GAP / 2, minLen, fit: false } as cytoscape.LayoutOptions).run();
  // the title of a stream is a node of its own beside the top of its box: cytoscape draws edges over the label
  // of a compound node; arrows enter a box from above to its stages, so its left side stays free
  cy.nodes('[?lane]').forEach((lane) => {
    const title = String(lane.data('title') ?? '');
    const { width, height } = nodeSize(title, `bold ${NODE_FONT_PX}px ${titleFont}`);
    const box = lane.boundingBox({ includeLabels: false });
    cy.add({ group: 'nodes', data: { id: `title:${lane.id()}`, label: title, laneTitle: true, stream: lane.data('stream'), w: width, h: height }, position: { x: box.x1 - width / 2 - GAP / 2, y: box.y1 + height / 2 } }).ungrabify();
  });
  fitView(cy);
}

/** The default view: the whole diagram, but not shrunk below a readable size (then it starts at its top) */
function fitView(cy: cytoscape.Core) {
  cy.fit(undefined, 30);
  if (cy.zoom() < MIN_READABLE_ZOOM) {
    const box = cy.elements().boundingBox();
    cy.zoom(MIN_READABLE_ZOOM);
    cy.pan({ x: cy.width() / 2 - ((box.x1 + box.x2) / 2) * MIN_READABLE_ZOOM, y: 30 - box.y1 * MIN_READABLE_ZOOM });
  }
}

/** Where a click on a node goes */
function entryHref(n: DiagramNode, app: string): string | null {
  const q = app ? `?app=${encodeURIComponent(app)}` : '';
  switch (n.kind) {
    case 'feature':
      return `/features/${encodeURIComponent(n.ref)}${q}`;
    case 'workflow':
      return `/workflows/${encodeURIComponent(n.ref)}${q}`;
    case 'stage':
      return n.stream ? `/streams/${encodeURIComponent(n.stream)}${q}` : null;
    case 'object':
      return `/business-objects?id=${encodeURIComponent(n.ref)}${app ? `&app=${encodeURIComponent(app)}` : ''}`;
    case 'system':
    case 'service':
      return '/workspace';
    default:
      return null;
  }
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** SVG of the drawn diagram from the positions of cytoscape: shapes as boxes, edges as lines, the labels */
function toSvg(cy: cytoscape.Core, d: Diagram): string {
  const box = cy.elements().boundingBox();
  const pad = 20;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const parts: string[] = [];
  // stream boxes first (under everything), their titles last (over the edges), like on screen
  cy.nodes('[?lane]').forEach((lane) => {
    const { x1, y1, w, h } = lane.boundingBox({ includeLabels: false });
    parts.push(`<rect x="${x1}" y="${y1}" width="${w}" height="${h}" rx="8" fill="#f7fafc" stroke="#cbd5e0"/>`);
  });
  for (const e of d.edges) {
    const edge = cy.getElementById(`${e.kind}|${e.source}|${e.target}|${e.label}`);
    if (edge.empty()) continue;
    const s = edge.sourceEndpoint();
    const tp = edge.targetEndpoint();
    const k = EDGE_KINDS[e.kind];
    parts.push(`<line x1="${s.x}" y1="${s.y}" x2="${tp.x}" y2="${tp.y}" stroke="${k.color}" stroke-width="${k.width}"${k.line === 'dotted' ? ' stroke-dasharray="2 3"' : k.line === 'dashed' ? ' stroke-dasharray="6 4"' : ''}${k.arrow ? ' marker-end="url(#a)"' : ''}/>`);
    if (e.label) parts.push(`<text x="${(s.x + tp.x) / 2}" y="${(s.y + tp.y) / 2}" font-size="${EDGE_FONT_PX}" text-anchor="middle" fill="#4a5568">${esc(e.label)}</text>`);
  }
  for (const n of d.nodes) {
    const node = cy.getElementById(n.id);
    if (node.empty()) continue;
    const { x1, y1, w, h } = node.boundingBox({ includeLabels: false });
    parts.push(`<rect x="${x1}" y="${y1}" width="${w}" height="${h}" rx="6" fill="${String(node.style('background-color'))}" stroke="${String(node.style('border-color'))}" stroke-width="${String(node.style('border-width')).replace('px', '')}"/>`);
    parts.push(`<text x="${x1 + w / 2}" y="${y1 + h / 2}" font-size="${NODE_FONT_PX}" text-anchor="middle" dominant-baseline="middle" fill="${String(node.style('color'))}">${esc(String(node.data('label')))}</text>`);
  }
  cy.nodes('[?laneTitle]').forEach((title) => {
    const { x1, y1, w, h } = title.boundingBox({ includeLabels: false });
    parts.push(`<rect x="${x1}" y="${y1}" width="${w}" height="${h}" fill="#fff"/><text x="${x1 + w / 2}" y="${y1 + h / 2}" font-size="${NODE_FONT_PX}" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#2d3748">${esc(String(title.data('label')))}</text>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x1 - pad} ${box.y1 - pad} ${box.w + 2 * pad} ${box.h + 2 * pad}" width="${box.w + 2 * pad}" height="${box.h + 2 * pad}" font-family="sans-serif"><defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#4a5568"/></marker></defs><rect x="${box.x1 - pad}" y="${box.y1 - pad}" width="${box.w + 2 * pad}" height="${box.h + 2 * pad}" fill="#fff"/>${parts.join('')}</svg>`;
}

export default function DiagramPage() {
  const [params, setParams] = useSearchParams();
  // through the router, so the entry gets its index in the history and Back returns to the diagram
  const navigate = useNavigate();
  const location = useLocation();
  const resetView = useResetScreen();
  const mode = (MODES.some((m) => m.mode === params.get('mode')) ? params.get('mode') : 'events') as PageMode;
  const app = params.get('app') ?? '';
  const context = params.get('context') ?? '';
  const lifecycle = params.get('lifecycle') ?? '';
  const focus = params.get('focus') ?? '';
  const groupParam = params.get('group');
  const group = isUsageGroup(groupParam) ? groupParam : 'feature';
  const viewParam = params.get('view');
  const usageView = isUsageView(viewParam) ? viewParam : 'table';
  const sortParam = params.get('sort');
  const usageSort: UsageSort = isUsageSortKey(sortParam) ? { key: sortParam, dir: params.get('dir') === 'asc' ? 'asc' : 'desc' } : DEFAULT_USAGE_SORT;
  const stream = params.get('stream') ?? '';
  const expand = useMemo(() => (params.get('expand') ?? '').split(',').filter(Boolean), [params]);
  /** The diagram a saved zoom and position belong to */
  const viewKey = [mode, app, context, lifecycle, focus, stream, expand.join(',')].join('|');

  const [features, setFeatures] = useState<Feature[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<DiagramNode | null>(null);
  const cyRef = useRef<HTMLDivElement>(null);
  const cyInstance = useRef<cytoscape.Core | null>(null);

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    rememberSearch(SCREEN, next);
    setParams(next);
  };

  const loadLists = useCallback(() => {
    fetch(app ? `/api/features?app=${encodeURIComponent(app)}` : '/api/features')
      .then((r) => r.json())
      .then((data: Feature[]) => setFeatures(data))
      .catch(() => setFeatures([]));
    fetch('/api/streams')
      .then((r) => r.json())
      .then((data: Stream[]) => setStreams(Array.isArray(data) ? data : []))
      .catch(() => setStreams([]));
  }, [app]);
  useEffect(loadLists, [loadLists]);
  useOnCatalogRefresh(loadLists);

  const loadDiagram = useCallback(() => {
    // the Token spent report has its own data; the drawn diagram of another mode is dropped
    if (mode === 'usage') {
      setDiagram(null);
      return;
    }
    const q = new URLSearchParams({ mode: mode === 'unlinked' ? 'calls' : mode });
    if (app) q.set('app', app);
    if (context) q.set('bounded_context', context);
    if (lifecycle) q.set('lifecycle', lifecycle);
    if (focus && mode !== 'unlinked') q.set('focus', focus);
    if (stream && mode === 'events') q.set('stream', stream);
    if (expand.length && mode === 'data') q.set('expand', expand.join(','));
    setError(null);
    fetch(`/api/diagram?${q}`)
      .then(async (r) => {
        const body = (await r.json()) as Diagram & { error?: string };
        if (!r.ok) throw new Error(body.error ?? r.statusText);
        setDiagram(body);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [mode, app, context, lifecycle, focus, stream, expand]);
  useEffect(loadDiagram, [loadDiagram]);
  // a catalog write redraws the diagram in place (app.ui.refresh R1); the saved zoom and position of the view stay
  const reload = useCallback(() => {
    loadLists();
    loadDiagram();
  }, [loadLists, loadDiagram]);
  useOnCatalogRefresh(reload);

  useEffect(() => {
    cyInstance.current?.destroy();
    cyInstance.current = null;
    if (!diagram || mode === 'unlinked' || mode === 'usage' || !cyRef.current) return;
    const fontFamily = getComputedStyle(document.body).fontFamily;
    const font = `${NODE_FONT_PX}px ${fontFamily}`;
    const streamName = new Map(streams.map((s) => [s.stream, s.name || s.stream]));
    const lanes = [...new Set(diagram.nodes.filter((n) => n.kind === 'stage' && n.stream).map((n) => n.stream as string))];
    const elements: cytoscape.ElementDefinition[] = [
      // a stream is a box around its stages (its lanes)
      ...lanes.map((s) => ({ data: { id: `lane:${s}`, label: '', title: streamName.get(s) ?? s, stream: s, lane: true } })),
      ...diagram.nodes.map((n) => {
        const label = n.kind === 'hub' ? `${n.label} (${n.count ?? 0})` : n.kind === 'stage' ? `${n.ref} ${n.label}` : n.label;
        const slanted = n.kind === 'service' ? 48 : n.kind === 'system' ? 32 : 0;
        const { width, height } = nodeSize(label, font, slanted);
        const problem = Boolean(n.dangling) || n.issues.some((i) => i.severity !== 'info');
        return {
          data: { id: n.id, label, kind: n.kind, lifecycle: n.lifecycle ?? '', problem: problem ? 'yes' : '', w: width, h: height, ...(n.kind === 'stage' && n.stream ? { parent: `lane:${n.stream}` } : {}) },
        };
      }),
      ...diagram.edges.map((e) => ({ data: { id: `${e.kind}|${e.source}|${e.target}|${e.label}`, source: e.source, target: e.target, kind: e.kind, label: e.kind === 'step' || e.kind === 'calls' ? '' : e.label } })),
    ];
    const cy = cytoscape({
      container: cyRef.current,
      elements,
      layout: { name: 'preset' },
      style: [
        {
          selector: 'node',
          style: {
            shape: 'round-rectangle',
            width: 'data(w)',
            height: 'data(h)',
            label: 'data(label)',
            'text-wrap': 'wrap',
            'text-max-width': `${NODE_TEXT_MAX}px`,
            'text-valign': 'center',
            'text-halign': 'center',
            'font-size': NODE_FONT_PX,
            'font-family': fontFamily,
            color: '#fff',
            'background-color': LIFECYCLE_COLORS.implemented,
            'border-width': 0,
            'border-color': PROBLEM,
          },
        },
        ...LIFECYCLES.map((l) => ({ selector: `node[kind="feature"][lifecycle="${l}"]`, style: { 'background-color': LIFECYCLE_COLORS[l] } })),
        ...Object.entries(NODE_KINDS)
          .filter(([kind]) => kind !== 'feature')
          .map(([kind, k]) => ({ selector: `node[kind="${kind}"]`, style: { shape: k.shape, 'background-color': k.color ?? '#999' } })),
        { selector: 'node[kind="stage"], node[kind="event"]', style: { color: '#1a202c' } },
        { selector: 'node[kind="event"]', style: { 'border-width': 2, 'border-style': 'dashed' } },
        { selector: 'node[lifecycle="draft"]', style: { 'border-width': 2, 'border-style': 'dashed', 'border-color': '#744210' } },
        { selector: 'node[problem="yes"]', style: { 'border-width': 3, 'border-style': 'solid', 'border-color': PROBLEM } },
        {
          selector: 'node[?lane]',
          style: {
            shape: 'round-rectangle',
            'background-color': '#f7fafc',
            'background-opacity': 1,
            'border-width': 1,
            'border-color': '#cbd5e0',
            color: '#4a5568',
            padding: '16px',
          },
        },
        {
          selector: 'node[?laneTitle]',
          style: {
            shape: 'round-rectangle',
            'background-color': '#ffffff',
            'background-opacity': 1,
            'border-width': 0,
            color: '#2d3748',
            'font-weight': 'bold',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 2,
            'curve-style': 'bezier',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1.2,
            label: 'data(label)',
            'font-size': EDGE_FONT_PX,
            'font-family': fontFamily,
            color: '#4a5568',
            'text-rotation': 'autorotate',
            'text-background-color': '#ffffff',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
          },
        },
        ...Object.entries(EDGE_KINDS).map(([kind, k]) => ({
          selector: `edge[kind="${kind}"]`,
          style: { 'line-color': k.color, 'target-arrow-color': k.color, 'line-style': k.line, width: k.width, 'target-arrow-shape': k.arrow ? 'triangle' : 'none' },
        })),
        { selector: `node[id="${focus.replace(/"/g, '\\"')}"]`, style: { 'border-width': 4, 'border-color': '#2b6cb0', 'border-style': 'double' } },
      ] as cytoscape.StylesheetJson,
    });
    cyInstance.current = cy;
    layout(cy, `${EDGE_FONT_PX}px ${fontFamily}`, fontFamily);
    // the saved zoom and position of this diagram; one that cannot be applied resets the screen (R5)
    const saved = savedState(SCREEN)?.viewport;
    const viewport = readViewport(saved);
    if (saved !== undefined && (!viewport || (viewport.key === viewKey && !applyViewport(cy, viewport)))) {
      fitView(cy);
      resetView();
    }
    let viewportTimer: ReturnType<typeof setTimeout> | undefined;
    cy.on('viewport', () => {
      clearTimeout(viewportTimer);
      viewportTimer = setTimeout(() => {
        if (!cy.destroyed()) patchScreen(SCREEN, { viewport: { key: viewKey, zoom: cy.zoom(), pan: { ...cy.pan() } } });
      }, 300);
    });
    const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
    cy.on('tap', 'node', (evt) => {
      if (evt.target.data('laneTitle')) {
        navigate(`/streams/${encodeURIComponent(String(evt.target.data('stream')))}${app ? `?app=${encodeURIComponent(app)}` : ''}`);
        return;
      }
      const n = byId.get(String(evt.target.id()));
      if (!n) return;
      // a folded object expands in place; everything else opens its entry
      if (n.kind === 'hub') return set({ expand: [...expand, n.ref].join(',') });
      const href = entryHref(n, app);
      if (href) navigate(href);
    });
    cy.on('cxttap', 'node', (evt) => {
      if (byId.has(String(evt.target.id()))) set({ focus: String(evt.target.id()) });
    });
    cy.on('mouseover', 'node', (evt) => setHovered(byId.get(String(evt.target.id())) ?? null));
    cy.on('mouseout', 'node', () => setHovered(null));
    return () => {
      clearTimeout(viewportTimer);
      cy.destroy();
      cyInstance.current = null;
    };
    // `set` changes with params; the graph is rebuilt when the diagram changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagram, streams]);

  const contexts = Array.from(new Set(features.map((f) => f.bounded_context))).sort();
  // a saved filter for a context or stream that no longer exists: the screen goes back to its defaults (R5)
  const stale = (context !== '' && features.length > 0 && !contexts.includes(context)) || (stream !== '' && streams.length > 0 && !streams.some((s) => s.stream === stream));
  useEffect(() => {
    if (stale) resetView();
  }, [stale, resetView]);
  // Reset view of a diagram already at its default filters: back to the default zoom and position
  const resetMark = (location.state as { screenReset?: number } | null)?.screenReset;
  useEffect(() => {
    if (resetMark && cyInstance.current) fitView(cyInstance.current);
  }, [resetMark]);
  const kinds = mode === 'unlinked' || mode === 'usage' ? null : MODE_KINDS[mode];
  const drawn = mode !== 'unlinked' && mode !== 'usage';
  const select = 'px-3 py-2 border border-border-strong rounded bg-surface text-fg text-sm';
  const button = 'px-3 py-2 rounded border border-border-strong bg-surface text-sm text-fg hover:bg-surface-muted';

  return (
    <div className="min-h-full p-8">
      <div className="max-w-7xl mx-auto">
        <div className="mb-4 flex items-center">
          <h1 className="text-2xl font-bold">{t('nav.graph')}</h1>
          <FormHelpHint hintKey="graph" />
        </div>
        <div className="mb-4 flex flex-wrap gap-2" role="tablist">
          {MODES.map((m) => (
            <button
              key={m.mode}
              role="tab"
              aria-selected={mode === m.mode}
              onClick={() => set({ mode: m.mode, focus: null })}
              className={`px-4 py-2 rounded text-sm font-medium ${mode === m.mode ? 'bg-accent text-accent-on' : 'bg-surface-muted text-fg-2 hover:bg-surface-strong'}`}
            >
              {t(m.title)}
              {m.mode === 'unlinked' && diagram?.unlinked.length ? ` (${diagram.unlinked.length})` : ''}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          {mode !== 'usage' && (
            <>
              <select value={context} onChange={(e) => set({ context: e.target.value })} className={select} aria-label={t('diagram.context')}>
                <option value="">{t('graph.allContexts')}</option>
                {contexts.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select value={lifecycle} onChange={(e) => set({ lifecycle: e.target.value })} className={select} aria-label={t('diagram.lifecycle')}>
                <option value="">{t('graph.allLifecycles')}</option>
                {LIFECYCLES.filter((l) => l !== 'removed').map((l) => (
                  <option key={l} value={l}>
                    {t(`lifecycle.${l}`)}
                  </option>
                ))}
              </select>
            </>
          )}
          {mode === 'events' && (
            <select value={stream} onChange={(e) => set({ stream: e.target.value })} className={select} aria-label={t('diagram.stream')}>
              <option value="">{t('diagram.allStreams')}</option>
              {streams.map((s) => (
                <option key={s.stream} value={s.stream}>
                  {s.name || s.stream}
                </option>
              ))}
            </select>
          )}
          {focus && drawn && (
            <button className={button} onClick={() => set({ focus: null })}>
              {t('diagram.clearFocus', { node: diagram?.nodes.find((n) => n.id === focus)?.label ?? focus })}
            </button>
          )}
          {mode === 'data' && expand.length > 0 && (
            <button className={button} onClick={() => set({ expand: null })}>
              {t('diagram.foldAll')}
            </button>
          )}
          {drawn && (
            <>
              <button className={button} onClick={() => cyInstance.current && download(`diagram-${mode}.png`, cyInstance.current.png({ output: 'blob', full: true, scale: 2, bg: '#ffffff' }))}>
                {t('diagram.exportPng')}
              </button>
              <button className={button} onClick={() => cyInstance.current && diagram && download(`diagram-${mode}.svg`, new Blob([toSvg(cyInstance.current, diagram)], { type: 'image/svg+xml' }))}>
                {t('diagram.exportSvg')}
              </button>
            </>
          )}
        </div>

        {error && <div className="mb-4 rounded border border-danger-border bg-danger-soft p-3 text-sm text-danger-fg">{error}</div>}

        {mode === 'usage' ? (
          <UsageReport
            group={group}
            view={usageView}
            sort={usageSort}
            app={app}
            onGroup={(g) => set({ group: g === 'feature' ? null : g })}
            onView={(v) => set({ view: v === 'table' ? null : v })}
            onSort={(x) => (x.key === DEFAULT_USAGE_SORT.key && x.dir === DEFAULT_USAGE_SORT.dir ? set({ sort: null, dir: null }) : set({ sort: x.key, dir: x.dir }))}
          />
        ) : mode === 'unlinked' ? (
          <div className="bg-surface rounded shadow p-4">
            <p className="text-sm text-fg-2 mb-3">{t('diagram.unlinkedIntro')}</p>
            {!diagram ? (
              <p className="text-meta">{t('common.loading')}</p>
            ) : diagram.unlinked.length === 0 ? (
              <p className="text-fg-2">{t('diagram.unlinkedNone')}</p>
            ) : (
              <ul className="divide-y divide-border">
                {diagram.unlinked.map((u) => (
                  <li key={`${u.kind}|${u.id}|${u.code}`} className="py-3">
                    <Link
                      to={u.kind === 'feature' ? `/features/${encodeURIComponent(u.id)}` : `/business-objects?id=${encodeURIComponent(u.id)}`}
                      className="font-medium text-accent-fg underline"
                    >
                      {u.name}
                    </Link>{' '}
                    <code className="text-xs text-meta">{u.id}</code> <span className="ml-1 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-warn-fg">{u.code}</span>
                    <p className="mt-1 text-sm text-fg-2">{u.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            {diagram && diagram.notShown > 0 && (
              <p className="mb-2 text-sm text-fg-2">
                {t('diagram.notShown', { count: diagram.notShown })}{' '}
                {diagram.unlinked.length > 0 && (
                  <button className="text-accent-fg underline" onClick={() => set({ mode: 'unlinked', focus: null })}>
                    {t('diagram.showUnlinked', { count: diagram.unlinked.length })}
                  </button>
                )}
              </p>
            )}
            <div className="bg-surface rounded shadow p-4 relative">
              {diagram && diagram.nodes.length === 0 && <p className="absolute inset-x-4 top-4 text-sm text-meta">{t('diagram.empty')}</p>}
              <div ref={cyRef} style={{ width: '100%', height: '70vh' }} data-testid="diagram-canvas" />
            </div>
            <div className="mt-2 min-h-12 text-sm" aria-live="polite">
              {hovered ? (
                <div className="rounded border border-border bg-surface p-2">
                  <span className="font-medium text-fg">{hovered.label}</span> <code className="text-xs text-meta">{hovered.ref}</code>
                  {hovered.dangling && <div className="text-danger-fg">{t(hovered.dangling === 'no_emitter' ? 'diagram.noEmitter' : 'diagram.noConsumer')}</div>}
                  {hovered.issues.map((i) => (
                    <div key={`${i.code}|${i.message}`} className={i.severity === 'info' ? 'text-fg-2' : 'text-danger-fg'}>
                      {i.code}: {i.message}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="text-meta">{t('diagram.hint')}</span>
              )}
            </div>
            {kinds && (
              <div className="mt-4 bg-surface rounded shadow p-4">
                <h3 className="font-semibold mb-2">{t('graph.legend')}</h3>
                <div className="flex flex-wrap gap-4 text-sm">
                  {kinds.nodes.includes('feature') &&
                    LIFECYCLES.filter((l) => l !== 'removed').map((l) => (
                      <div key={l} className="flex items-center gap-2">
                        <div className="w-4 h-4 rounded" style={{ backgroundColor: LIFECYCLE_COLORS[l] }} />
                        <span>
                          {t('diagram.nodeFeature')}: {t(`lifecycle.${l}`)}
                        </span>
                      </div>
                    ))}
                  {kinds.nodes
                    .filter((k) => k !== 'feature')
                    .map((k) => (
                      <div key={k} className="flex items-center gap-2">
                        <div className="w-4 h-4 rounded-sm border border-border-strong" style={{ backgroundColor: NODE_KINDS[k].color }} />
                        <span>{t(NODE_KINDS[k].title)}</span>
                      </div>
                    ))}
                  {kinds.edges.map((k) => (
                    <div key={k} className="flex items-center gap-2">
                      <svg width="28" height="10" aria-hidden>
                        <line x1="0" y1="5" x2="22" y2="5" stroke={EDGE_KINDS[k].color} strokeWidth={EDGE_KINDS[k].width} strokeDasharray={EDGE_KINDS[k].line === 'dashed' ? '5 3' : EDGE_KINDS[k].line === 'dotted' ? '2 3' : undefined} />
                        {EDGE_KINDS[k].arrow && <polygon points="22,1 28,5 22,9" fill={EDGE_KINDS[k].color} />}
                      </svg>
                      <span>{t(EDGE_KINDS[k].title)}</span>
                    </div>
                  ))}
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded" style={{ border: `3px solid ${PROBLEM}` }} />
                    <span>{t('diagram.problem')}</span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

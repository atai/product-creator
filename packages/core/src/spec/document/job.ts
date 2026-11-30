import type { ProjectModel } from '../../project/model';
import { readDocuments, type Brand, type DocumentSettings } from '../../project/documents';
import type { CatalogModel } from '../../validation/model';
import { buildParts, type DiagramSet, type PartsWarning } from '../../diagram/parts';
import { composeDocument } from './blocks';
import { checkDocument, hasBlockers, type DocumentIssue } from './check';
import { resolveDocument, type ResolvedDiagrams, type ResolvedPage } from './profiles';
import type { ComposedDocument } from './types';
import type { DocMessages } from '../messages';

/**
 * Everything the print window needs to lay out a document (PRODUCTCREATOR-19, spec.document.layout and export): plain data,
 * so the window runs without Node and without files. Built from a snapshot of the catalog and the settings.
 */
export interface PrintJob {
  document: ComposedDocument;
  documentId: string;
  name: string;
  number?: string;
  version?: string;
  profile: string;
  language: string;
  page: ResolvedPage;
  diagrams: ResolvedDiagrams;
  /** Look only: it never changes what the document says */
  brand?: Pick<Brand, 'id' | 'accent' | 'font' | 'footer'> & { logo?: string };
  parts: DiagramSet;
  /** Names of goals for splitting an overview again */
  goals: { id: string; name: string }[];
  /** Goals of each feature, in the order of the goals of the project (inline diagrams stand in the chapter of their goal) */
  featureGoals: Record<string, string[]>;
  issues: DocumentIssue[];
  warnings: PartsWarning[];
  /** True while there are blockers from the check: every page has the watermark */
  watermark: boolean;
  labels: { draft: string; page: string; of: string; diagrams: string; sheet: string; contents: string; seeDiagram: string; overview: string; tags: string };
  /** Words the print uses, by language of the document */
  doc: Omit<DocMessages, 'seeDiagram' | 'alsoServes'> & { seeDiagramText: string };
  /** Paths of images the document uses (screens, logos), to be read by the host */
  images: string[];
  /** Page numbers of the previous pass by anchor; absent in the first pass */
  pageNumbers?: Record<string, number>;
}

/** Document settings by id (the built-in ones when there is no file) */
export function documentOf(project: ProjectModel, id: string): DocumentSettings | undefined {
  return readDocuments(project).settings.documents.find((d) => d.id === id);
}

export function buildPrintJob(project: ProjectModel, model: CatalogModel, settings: DocumentSettings): PrintJob {
  const read = readDocuments(project);
  const files = read.settings;
  const resolved = resolveDocument(project, model, files, settings);
  const document = composeDocument(resolved, { root: project.root });
  const dm = resolved.messages.doc;
  const parts = buildParts(resolved.spec, { overview: resolved.diagrams.overview, details: resolved.diagrams.details }, { partName: (key) => (key === 'overview:scopes' ? dm.overviewScopes : dm.overviewGoals), titles: { links: dm.linksTitle, data: dm.dataTitle } });
  const issues = checkDocument(project, files, resolved, { settingsErrors: read.errors });
  for (const w of parts.warnings) issues.push({ code: w.code, severity: 'warning', target: w.key, message: w.message });
  const m = resolved.messages;
  const images = new Set<string>();
  for (const b of document.blocks) {
    if (b.type === 'screen' && b.content.screen.exists) images.add(b.content.screen.file);
    if (b.type === 'parties') for (const p of b.content.parties) if (p.logo) images.add(p.logo);
  }
  if (resolved.brand?.logo) images.add(resolved.brand.logo);
  return {
    document,
    documentId: settings.id,
    name: resolved.document.name,
    ...(resolved.document.number ? { number: resolved.document.number } : {}),
    ...(resolved.document.version ? { version: resolved.document.version } : {}),
    profile: resolved.profile,
    language: resolved.language,
    page: resolved.page,
    diagrams: resolved.diagrams,
    ...(resolved.brand ? { brand: { id: resolved.brand.id, accent: resolved.brand.accent, font: resolved.brand.font, footer: resolved.brand.footer, logo: resolved.brand.logo } } : {}),
    parts,
    goals: resolved.spec.goals.map((g) => ({ id: g.id, name: g.name })),
    featureGoals: Object.fromEntries(resolved.spec.features.map((f) => [f.data.id, resolved.spec.goals.filter((g) => f.goals.includes(g.id)).map((g) => g.id)])),
    issues,
    warnings: parts.warnings,
    watermark: hasBlockers(issues),
    labels: { draft: m.doc.draft, page: m.doc.page, of: m.doc.of, diagrams: m.doc.appendix, sheet: m.doc.page, contents: m.contents, seeDiagram: m.doc.seeDiagram(0).replace('0', '{n}'), overview: m.doc.overviews, tags: m.doc.tags },
    doc: (() => {
      const { seeDiagram: _a, alsoServes: _b, ...rest } = m.doc;
      return { ...rest, seeDiagramText: m.doc.seeDiagram(0).replace('0', '{n}') };
    })(),
    images: [...images],
  };
}

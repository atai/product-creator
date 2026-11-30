import type { Brand, DocumentSettings, Party } from './documents';

/** Translatable texts of a party, brand or document by path: pure, so the app can list them too (spec.document.configure R4) */
type Texts = Record<string, string>;
export function translatableTexts(kind: 'party' | 'brand' | 'document', e: Party | Brand | DocumentSettings): Texts {
  const out: Texts = {};
  const put = (p: string, v: string | undefined) => v && (out[p] = v);
  if (kind === 'party') {
    const p = e as Party;
    put('name', p.name);
    put('shortName', p.shortName);
    (p.details ?? []).forEach((d, i) => {
      put(`details.${i}.label`, d.label);
      put(`details.${i}.value`, d.value);
    });
    put('signatory.position', p.signatory?.position);
    put('signatory.basis', p.signatory?.basis);
  } else if (kind === 'brand') {
    put('footer', (e as Brand).footer);
  } else {
    const d = e as DocumentSettings;
    put('name', d.name);
    put('basis', d.basis);
    (d.parties ?? []).forEach((r, i) => put(`parties.${i}.label`, r.label));
    (d.texts ?? []).forEach((t) => {
      put(`texts.${t.id}.title`, t.title);
      put(`texts.${t.id}.body`, t.body);
    });
    (d.revisions ?? []).forEach((r, i) => put(`revisions.${i}.summary`, r.summary));
  }
  return out;
}


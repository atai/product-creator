import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { textRefs } from '@pc/core/validation/specRefs';
import { t } from '@/i18n';

/**
 * References to spec items of other features on the feature page (PRODUCTCREATOR-41, catalog.spec_refs.show): a reference
 * is a link that opens the other feature at the item, and each item lists the items of other features that refer to it.
 */
export interface ResolvedRef {
  feature: string;
  item: string;
  via: 'text' | 'covers' | 'refines' | 'supersedes';
  path: string;
  name?: string;
  exists: boolean;
}
export interface ItemRefs {
  refers: ResolvedRef[];
  referredBy: ResolvedRef[];
}
/** Per item id (R1, A1, …) */
export type SpecRefsOf = Record<string, ItemRefs>;

/** The references of the items of a feature (GET /api/spec-refs) */
export function useSpecRefs(featureId: string, app?: string): SpecRefsOf {
  const [refs, setRefs] = useState<SpecRefsOf>({});
  useEffect(() => {
    let alive = true;
    const q = app ? `&app=${encodeURIComponent(app)}` : '';
    fetch(`/api/spec-refs?feature=${encodeURIComponent(featureId)}${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items: ({ item: string } & ItemRefs)[] } | null) => alive && setRefs(Object.fromEntries((data?.items ?? []).map(({ item, ...rest }) => [item, rest]))))
      .catch(() => alive && setRefs({}));
    return () => {
      alive = false;
    };
  }, [featureId, app]);
  return refs;
}

/** The page of a feature, open at an item (the page scrolls to it) */
export const refHref = (feature: string, item: string) => `/features/${encodeURIComponent(feature)}?item=${encodeURIComponent(item)}`;

export function RefLink({ feature, item, name }: { feature: string; item: string; name?: string }) {
  return (
    <Link href={refHref(feature, item)} title={name} data-testid="spec-ref" data-ref={`${feature}#${item}`} className="font-mono text-xs text-accent hover:underline">
      {feature}#{item}
    </Link>
  );
}

/** A reference that does not resolve is shown as written, marked */
const Unresolved = ({ raw }: { raw: string }) => (
  <span className="font-mono text-xs text-danger" title={t('spec.refUnknown')} data-testid="spec-ref-unknown">
    {raw}
  </span>
);

/** A text with the references in it as links */
export function RefText({ text, refs }: { text: string; refs: SpecRefsOf }) {
  const found = textRefs(text);
  if (!found.length) return <>{text}</>;
  const known = new Map(Object.values(refs).flatMap((r) => r.refers.filter((x) => x.via === 'text').map((x) => [`${x.feature}#${x.item}`, x] as const)));
  const parts: React.ReactNode[] = [];
  let last = 0;
  found.forEach((r, i) => {
    parts.push(<Fragment key={`t${i}`}>{text.slice(last, r.index)}</Fragment>);
    const target = known.get(`${r.feature}#${r.item}`);
    parts.push(target?.exists ? <RefLink key={`r${i}`} feature={r.feature} item={r.item} name={target.name} /> : <Unresolved key={`r${i}`} raw={r.raw} />);
    last = r.index + r.raw.length;
  });
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}

/** A value of covers, refines or supersedes: <featureId>#<item> of another feature is a link, an item of this feature is as written */
export function RefValue({ value, own, refs, item }: { value: string; own: string; refs: SpecRefsOf; item: string }) {
  const at = value.indexOf('#');
  if (at < 0) return <span className="font-mono text-xs">{value}</span>;
  const feature = value.slice(0, at);
  const target = refs[item]?.refers.find((r) => r.via !== 'text' && `${r.feature}#${r.item}` === value);
  if (feature === own) return <span className="font-mono text-xs">{value}</span>;
  return target?.exists ? <RefLink feature={feature} item={value.slice(at + 1)} name={target.name} /> : <Unresolved raw={value} />;
}

/** `label a, b` for the values of one field; nothing for an empty list */
export function RefValues({ label, values, own, refs, item }: { label: string; values: string[] | undefined; own: string; refs: SpecRefsOf; item: string }) {
  if (!values?.length) return null;
  return (
    <span className="text-xs text-meta mr-2" data-testid={`spec-ref-field-${label}`}>
      {label}{' '}
      {values.map((v, i) => (
        <Fragment key={v}>
          {i > 0 ? ', ' : ''}
          <RefValue value={v} own={own} refs={refs} item={item} />
        </Fragment>
      ))}
    </span>
  );
}

/** The items of other features that refer to this item */
export function ReferredBy({ refs, item }: { refs: SpecRefsOf; item: string }) {
  const list = refs[item]?.referredBy ?? [];
  if (!list.length) return null;
  const seen = new Set<string>();
  const once = list.filter((r) => (seen.has(`${r.feature}#${r.item}`) ? false : (seen.add(`${r.feature}#${r.item}`), true)));
  return (
    <div className="ml-6 text-xs text-meta" data-testid="referred-by">
      {t('spec.referredBy')}{' '}
      {once.map((r, i) => (
        <Fragment key={`${r.feature}#${r.item}`}>
          {i > 0 ? ', ' : ''}
          <RefLink feature={r.feature} item={r.item} name={r.name} />
        </Fragment>
      ))}
    </div>
  );
}

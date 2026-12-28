import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useOnCatalogRefresh } from '@/catalogRefresh';
import { breakable } from '@/components/ui/breakable';
import { t } from '@/i18n';
import CatalogPageLayout from '@/components/CatalogPageLayout';

interface Operation {
  key: string;
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
  deprecated?: boolean;
}
interface Spec {
  file: string;
  title?: string;
  version?: string;
  operations: Operation[];
  error?: string;
  missing?: boolean;
}
interface ServiceInterfaces {
  appId: string;
  appName: string;
  projectId: string;
  specs: Spec[];
}

/** Interface specifications (OpenAPI) of the opened services — first step of PRODUCTCREATOR-9 */
export default function InterfacesPage() {
  const app = useSearchParams().get('app') ?? '';
  const [data, setData] = useState<ServiceInterfaces[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch(`/api/interfaces${app ? `?app=${encodeURIComponent(app)}` : ''}`)
      .then((r) => r.json())
      .then((d) => (Array.isArray(d) ? setData(d) : setError(d.error ?? t('interfaces.loadFailed'))))
      .catch((e: unknown) => setError(String(e)));
  }, [app]);
  useEffect(load, [load]);
  // a catalog write updates the interfaces in place (app.ui.refresh R1)
  useOnCatalogRefresh(load);

  return (
    <CatalogPageLayout title={t('interfaces.title')} description={t('interfaces.lead')} hintKey="interfaces">
      {error && <div className="text-danger">{error}</div>}
      {data && data.length === 0 && <p className="text-meta">{t('interfaces.none')}</p>}
      {data?.map((svc) => (
        <section key={svc.appId} className="bg-surface rounded-lg shadow p-5 mb-6">
          <h2 className="text-lg font-semibold">
            {svc.appName} <span className="text-sm text-meta font-normal">{svc.appId}</span>
          </h2>
          {svc.specs.map((spec) => (
            <div key={spec.file} className="mt-3">
              <div className="text-sm font-medium">
                {spec.title ?? t('interfaces.untitled')} {spec.version && <span className="text-meta">v{spec.version}</span>}
              </div>
              <div className="text-xs text-meta font-mono">{spec.file}</div>
              {spec.missing ? (
                <div className="text-sm text-warn-fg">
                  <Link href="/workspace" className="underline">
                    {t('interfaces.notGenerated')}
                  </Link>
                </div>
              ) : (
                spec.error && <div className="text-sm text-danger">{spec.error}</div>
              )}
              <div className="mt-2 max-w-full overflow-x-auto" data-testid="interfaces-ops-table">
                <table className="w-full table-fixed text-sm">
                  <tbody>
                    {spec.operations.map((op) => (
                      <tr key={op.key} className={`border-b last:border-0 ${op.deprecated ? 'text-meta line-through' : ''}`}>
                        <td className="py-1 pr-3 font-mono text-xs w-20">{op.method}</td>
                        <td className="py-1 pr-3 font-mono text-xs break-words">{breakable(op.path)}</td>
                        <td className="py-1 pr-3 text-xs text-meta break-words">{op.operationId}</td>
                        <td className="py-1 text-xs break-words">{op.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </section>
      ))}
    </CatalogPageLayout>
  );
}

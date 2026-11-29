/**
 * Error reporting of the renderer (PRODUCTCREATOR-26, app.error.report R1): unhandled errors and promise
 * rejections go to the main process, which sends them with its DSN, release and environment. Started only
 * when the main process reports (window.pc.errorReporting); events are scrubbed here and again in main.
 */
import { init } from '@sentry/electron/renderer';
import { DATA_COLLECTION, EXCLUDED_RENDERER_INTEGRATIONS, scrubBreadcrumb, scrubEvent, TEST_ERROR_MESSAGE } from '../../shared/sentry';

export function initRendererErrorReporting(): void {
  const mode = window.pc.errorReporting;
  if (mode === 'off') return;
  init({
    tracesSampleRate: 0,
    dataCollection: DATA_COLLECTION,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    integrations: (defaults) => defaults.filter((integration) => !EXCLUDED_RENDERER_INTEGRATIONS.has(integration.name)),
  });
  if (mode === 'test') {
    // acceptance A3: an unhandled error of the renderer, reported like a real one
    setTimeout(() => {
      throw new Error(`${TEST_ERROR_MESSAGE} (renderer)`);
    }, 3000);
  }
}

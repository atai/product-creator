/**
 * Error reporting of the main process (PRODUCTCREATOR-26, app.error.report). The MCP server runs in this
 * process, so its unhandled errors are covered too (R1). The DSN is set at build time by the release workflow
 * (`SENTRY_DSN` → `__PC_SENTRY_DSN__`); without it, or in a dev run, nothing is initialized (R3).
 */
import { app } from 'electron';
import * as Sentry from '@sentry/electron/main';
import { setProblemReporter } from '@pc/core/problems';
import { ERROR_REPORTING_SWITCH, ERROR_REPORTING_TEST_ENV, EXCLUDED_MAIN_INTEGRATIONS, mainReportingOptions, problemReporter, TEST_ERROR_MESSAGE } from '../shared/sentry';

declare const __PC_SENTRY_DSN__: string;

let enabled = false;

/** Must run before `app.ready` and after userData is set (the offline queue lives there) */
export function initErrorReporting(): boolean {
  const options = mainReportingOptions(__PC_SENTRY_DSN__, app.getVersion(), app.isPackaged);
  if (!options) return false;
  Sentry.init({
    ...options,
    integrations: (defaults) => defaults.filter((integration) => !EXCLUDED_MAIN_INTEGRATIONS.has(integration.name)),
  });
  enabled = true;
  // problems the core finds (an agent spec chunk over its budget, PRODUCTCREATOR-62) are errors of the app too
  setProblemReporter(problemReporter((event) => Sentry.captureMessage(event.message, { level: event.level, tags: event.tags, fingerprint: event.fingerprint })));
  if (process.env[ERROR_REPORTING_TEST_ENV]) {
    // an unhandled error, reported through the same path as a real one
    setTimeout(() => {
      throw new Error(`${TEST_ERROR_MESSAGE} (main)`);
    }, 3000);
  }
  return true;
}

/** Switches for the window: whether its renderer reports, and whether it raises the test error */
export function errorReportingArguments(): string[] {
  if (!enabled) return [];
  return [`${ERROR_REPORTING_SWITCH}=${process.env[ERROR_REPORTING_TEST_ENV] ? 'test' : 'on'}`];
}

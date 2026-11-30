import { describe, expect, it } from 'vitest';
import type { ErrorEvent } from '@sentry/electron/renderer';
import {
  appPath,
  DATA_COLLECTION,
  errorReportingMode,
  EXCLUDED_MAIN_INTEGRATIONS,
  FILTERED,
  mainReportingOptions,
  problemReporter,
  type ProblemEvent,
  scrubBreadcrumb,
  scrubEvent,
  scrubText,
  scrubUrl,
  sentryEnvironment,
  sentryRelease,
} from './sentry';

// app.error.report A1 (R4): the scrubber
describe('error reporting scrubber', () => {
  it('removes MCP tokens, relay keys and Bearer values', () => {
    const text = 'token pcmcp_AbC-123_x key rld_k9 session rly_s1 Authorization: Bearer eyJhbGciOi.x.y';
    const out = scrubText(text);
    expect(out).not.toMatch(/pcmcp_A|rld_k9|rly_s1|eyJhbGciOi/);
    expect(out).toContain(FILTERED);
    expect(out).toContain(`Bearer ${FILTERED}`);
  });

  it('removes user paths on macOS, Linux and Windows', () => {
    const out = scrubText("ENOENT: open '/Users/alice/work/acme/product-creator.yml' and /home/bob/x and C:\\Users\\carol\\proj\\a.yml");
    expect(out).not.toMatch(/alice|acme|bob|carol|proj/);
    expect(out).toContain('[path]');
  });

  it('keeps the first line of an error and drops quoted YAML content', () => {
    const event = {
      type: undefined,
      exception: {
        values: [{ type: 'YAMLException', value: 'bad indentation (3:5)\n\n 2 | secret: customer roadmap\n 3 |   bad' }],
      },
    } as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.exception?.values?.[0]?.value).toBe('bad indentation (3:5)');
  });

  it('drops user, server name, extra, request body and headers, frame variables and source lines', () => {
    const event = {
      type: undefined,
      user: { ip_address: '10.0.0.1', username: 'alice' },
      server_name: 'alice-macbook',
      extra: { entry: { id: 'catalog.secret.plan' } },
      request: { url: 'file:///Users/alice/app/index.html?x=1#/features/catalog.secret.plan', data: '{"name":"x"}', headers: { Authorization: 'Bearer abc' }, cookies: { a: 'b' } },
      exception: {
        values: [
          {
            type: 'Error',
            value: 'failed',
            stacktrace: {
              frames: [{ filename: 'app:///out/main/index.js', abs_path: '/Users/alice/x.js', vars: { content: 'roadmap' }, context_line: 'const secret = 1', pre_context: ['a'], post_context: ['b'] }],
            },
          },
        ],
      },
    } as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.server_name).toBeUndefined();
    expect(out.extra).toBeUndefined();
    expect(out.request).toEqual({ url: '[path]#/features' });
    const frame = out.exception?.values?.[0]?.stacktrace?.frames?.[0];
    expect(frame).toEqual({ filename: 'app:///out/main/index.js', abs_path: '[path]' });
    expect(JSON.stringify(out)).not.toMatch(/alice|roadmap|secret|Bearer abc/);
  });

  it('scrubs breadcrumbs: console dropped, data reduced, routes cut to their first segment', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'Loaded features /Users/alice/a.yml' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '#/features/a.b', to: '#/streams/x.y?q=1' } })).toEqual({
      category: 'navigation',
      data: { from: '#/features', to: '#/streams' },
    });
    expect(
      scrubBreadcrumb({ category: 'electron.net', data: { method: 'GET', url: 'https://relay.example/x?key=rld_abc', status_code: 200, body: 'catalog' } })
    ).toEqual({ category: 'electron.net', data: { method: 'GET', url: 'https://relay.example/x', status_code: 200 } });
    const event = { type: undefined, breadcrumbs: [{ category: 'console', message: 'x' }, { category: 'ui.click', message: 'button pcmcp_tok' }] } as ErrorEvent;
    expect(scrubEvent(event).breadcrumbs).toEqual([{ category: 'ui.click', message: `button ${FILTERED}` }]);
  });

  it('keeps files of the app as app:/// paths, also when the app is installed in a home folder', () => {
    expect(appPath('file:///Users/alice/Applications/Product Creator.app/Contents/Resources/app.asar/out/renderer/assets/index-x.js')).toBe('app:///out/renderer/assets/index-x.js');
    expect(appPath('C:\\Users\\carol\\AppData\\Local\\Programs\\product-creator\\resources\\app.asar\\out\\main\\index.js')).toBe('app:///out/main/index.js');
    const event = {
      type: undefined,
      exception: { values: [{ type: 'Error', value: 'x', stacktrace: { frames: [{ filename: 'file:///Users/alice/Product Creator.app/Contents/Resources/app.asar/out/renderer/assets/index-x.js' }] } }] },
      debug_meta: { images: [{ type: 'sourcemap', code_file: 'file:///Users/alice/Product Creator.app/Contents/Resources/app.asar/out/renderer/assets/index-x.js', debug_id: 'd1' }] },
    } as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.exception?.values?.[0]?.stacktrace?.frames?.[0]?.filename).toBe('app:///out/renderer/assets/index-x.js');
    expect(out.debug_meta?.images?.[0]).toEqual({ type: 'sourcemap', code_file: 'app:///out/renderer/assets/index-x.js', debug_id: 'd1' });
    expect(JSON.stringify(out)).not.toContain('alice');
  });

  it('cuts a hash route URL', () => {
    expect(scrubUrl('app://renderer/index.html#/features/catalog.feature.edit')).toBe('app://renderer/index.html#/features');
    expect(scrubUrl('https://error.y.ecooz.net/api/1/envelope/?sentry_key=x')).toBe('https://error.y.ecooz.net/api/1/envelope/');
  });
});

// app.error.report A2 (R2, R3): options
describe('error reporting options', () => {
  it('is off without a DSN and in a dev run', () => {
    expect(mainReportingOptions('', '0.3.0', true)).toBeNull();
    expect(mainReportingOptions('  ', '0.3.0', true)).toBeNull();
    expect(mainReportingOptions('https://k@error.y.ecooz.net/1', '0.3.0', false)).toBeNull();
  });

  it('release and environment follow the version; no tracing, nothing about the user', () => {
    const options = mainReportingOptions('https://k@error.y.ecooz.net/1', '0.3.0', true);
    expect(options).toMatchObject({ release: 'product-creator@0.3.0', environment: 'production', tracesSampleRate: 0 });
    expect(mainReportingOptions('https://k@error.y.ecooz.net/1', '0.3.0-beta.1', true)?.environment).toBe('prerelease');
    expect(sentryRelease('1.2.3')).toBe('product-creator@1.2.3');
    expect(sentryEnvironment('1.2.3-rc.1')).toBe('prerelease');
    expect(DATA_COLLECTION).toMatchObject({ userInfo: false, stackFrameVariables: false, httpBodies: [], httpHeaders: false, cookies: false });
    expect([...EXCLUDED_MAIN_INTEGRATIONS]).toEqual(expect.arrayContaining(['SentryMinidump', 'LocalVariables', 'Console']));
  });

  it('reads the mode of the window from its command line', () => {
    expect(errorReportingMode(['electron', '--pc-error-reporting=on'])).toBe('on');
    expect(errorReportingMode(['--pc-error-reporting=test'])).toBe('test');
    expect(errorReportingMode(['--pc-error-reporting=yes'])).toBe('off');
    expect(errorReportingMode([])).toBe('off');
  });
});

describe('core problems (PRODUCTCREATOR-62, app.error.report R8)', () => {
  it('an agent spec chunk over budget is one error event per kind, with size and budget and no ids', () => {
    const sent: ProblemEvent[] = [];
    const report = problemReporter((e) => sent.push(e));
    report({ code: 'agent_spec_over_budget', kind: 'change', bytes: 544_286, budget: 16_000, count: 1 });
    report({ code: 'agent_spec_over_budget', kind: 'change', bytes: 600_000, budget: 16_000, count: 2 }); // same kind: once per session
    report({ code: 'agent_spec_over_budget', kind: 'manifest', bytes: 70_000, budget: 64_000, count: 1 });
    expect(sent).toEqual([
      {
        message: 'Agent spec change over budget: 544286 > 16000 bytes (1 chunk(s))',
        level: 'error',
        tags: { problem: 'agent_spec_over_budget', kind: 'change', bytes: '544286', budget: '16000', count: '1' },
        fingerprint: ['agent_spec_over_budget', 'change'],
      },
      expect.objectContaining({ fingerprint: ['agent_spec_over_budget', 'manifest'] }),
    ]);
  });

  it('the event passes the scrubber unchanged in what it says', () => {
    const sent: ProblemEvent[] = [];
    problemReporter((e) => sent.push(e))({ code: 'agent_spec_over_budget', kind: 'feature', bytes: 17_000, budget: 16_000, count: 5 });
    const scrubbed = scrubEvent({ type: undefined, message: sent[0].message, tags: sent[0].tags, extra: { x: 1 } } as ErrorEvent);
    expect(scrubbed.message).toBe(sent[0].message);
    expect(scrubbed.tags).toEqual(sent[0].tags);
  });
});

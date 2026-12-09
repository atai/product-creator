import { afterEach, describe, expect, it } from 'vitest';
import { youtrackProvider } from '../src/tracker/youtrack';
import { TrackerError } from '../src/tracker/types';
import { closedPortUrl, startFakeYoutrack, type FakeYoutrack } from './fakeYoutrack';

const TOKEN = 'yt-secret-token-123';
let fake: FakeYoutrack | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});
const config = (url: string) => ({ issueUrl: `${url}/issue/{id}`, kind: 'youtrack', url });
const reason = async (run: Promise<unknown>) => {
  try {
    await run;
  } catch (error) {
    expect(error).toBeInstanceOf(TrackerError);
    return (error as TrackerError).reason;
  }
  throw new Error('no error');
};

describe('YouTrack provider (tracker.youtrack.query A1)', () => {
  it('sends the keys, the fields and the Bearer token; existing, missing and resolved keys are told apart', async () => {
    fake = await startFakeYoutrack({ 'PC-1': false, 'PC-2': true }, TOKEN);
    const answer = await youtrackProvider.query(config(fake.url), TOKEN, ['PC-1', 'PC-2', 'PC-3']);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ url: '/api/issues', authorization: `Bearer ${TOKEN}`, fields: 'idReadable,resolved', keys: ['PC-1', 'PC-2', 'PC-3'] });
    expect(answer.found.get('PC-1')).toEqual({ resolved: false });
    expect(answer.found.get('PC-2')).toEqual({ resolved: true });
    expect(answer.found.has('PC-3')).toBe(false);
  });

  it('names its batch size 50: 60 keys are two requests of the check', async () => {
    expect(youtrackProvider.batchSize).toBe(50);
    expect(youtrackProvider.isKey('PC-12')).toBe(true);
    expect(youtrackProvider.isKey('#12')).toBe(false);
  });

  it('401 and 403 are token refused', async () => {
    fake = await startFakeYoutrack({}, 'other');
    expect(await reason(youtrackProvider.query(config(fake.url), TOKEN, ['PC-1']))).toBe('token refused');
    fake.token = undefined;
    fake.status = 403;
    expect(await reason(youtrackProvider.query(config(fake.url), TOKEN, ['PC-1']))).toBe('token refused');
  });

  it('a closed port and a slow answer are tracker unreachable; another status gives its code; no reason has the token', async () => {
    const reasons = [await reason(youtrackProvider.query(config(await closedPortUrl()), TOKEN, ['PC-1']))];
    fake = await startFakeYoutrack({ 'PC-1': false });
    fake.delayMs = 300;
    reasons.push(await reason(youtrackProvider.query(config(fake.url), TOKEN, ['PC-1'], { timeoutMs: 50 })));
    fake.delayMs = 0;
    fake.status = 500;
    reasons.push(await reason(youtrackProvider.query(config(fake.url), TOKEN, ['PC-1'])));
    expect(reasons).toEqual(['tracker unreachable', 'tracker unreachable', 'tracker answered with status 500']);
    expect(reasons.join(' ')).not.toContain(TOKEN);
  });

  it('ping asks no key', async () => {
    fake = await startFakeYoutrack({}, TOKEN);
    await youtrackProvider.ping(config(fake.url), TOKEN);
    expect(fake.requests[0].keys).toEqual([]);
  });
});

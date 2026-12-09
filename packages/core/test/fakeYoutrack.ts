import * as http from 'http';
import type { AddressInfo } from 'net';

/** A local fake YouTrack server (PRODUCTCREATOR-40): answers GET /api/issues for the keys of the query; nothing reaches a real tracker */
export interface FakeRequest {
  url: string;
  authorization?: string;
  query: string;
  fields: string;
  keys: string[];
}

export interface FakeYoutrack {
  url: string;
  requests: FakeRequest[];
  /** Key (upper case) → resolved; a key that is not here does not exist */
  issues: Record<string, boolean>;
  status: number;
  /** Delay of every answer in ms */
  delayMs: number;
  /** Token the server takes; another one gets 401 */
  token?: string;
  close(): Promise<void>;
}

export async function startFakeYoutrack(issues: Record<string, boolean> = {}, token?: string): Promise<FakeYoutrack> {
  const fake: FakeYoutrack = { url: '', requests: [], issues, status: 200, delayMs: 0, token, close: async () => undefined };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const query = url.searchParams.get('query') ?? '';
    const keys = query.replace(/^issue ID:\s*/, '').split(',').map((k) => k.trim()).filter(Boolean);
    fake.requests.push({ url: url.pathname, authorization: req.headers.authorization, query, fields: url.searchParams.get('fields') ?? '', keys });
    const answer = () => {
      if (fake.token && req.headers.authorization !== `Bearer ${fake.token}`) {
        res.writeHead(401).end('{}');
        return;
      }
      if (fake.status !== 200) {
        res.writeHead(fake.status).end('{}');
        return;
      }
      const body = keys.filter((k) => k.toUpperCase() in fake.issues).map((k) => ({ idReadable: k.toUpperCase(), resolved: fake.issues[k.toUpperCase()] ? 1700000000000 : null }));
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    };
    if (fake.delayMs) setTimeout(answer, fake.delayMs);
    else answer();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  return fake;
}

/** A fake Vault server: GET /v1/<path> with the Vault token gives a KV version 2 secret */
export async function startFakeVault(secret: Record<string, string>, vaultToken: string): Promise<{ url: string; requests: string[]; close(): Promise<void> }> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    requests.push(`${req.url} ${req.headers['x-vault-token']}`);
    if (req.headers['x-vault-token'] !== vaultToken) return void res.writeHead(403).end('{}');
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { data: secret, metadata: {} } }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The address of a port nobody listens on */
export async function closedPortUrl(): Promise<string> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return `http://127.0.0.1:${port}`;
}

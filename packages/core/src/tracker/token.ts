import * as fs from 'fs';
import * as path from 'path';
import type { TrackerConfig } from '../project/model';
import { appDataDir, tokenFile } from './dataDir';

/**
 * Where the token of the tracker comes from (PRODUCTCREATOR-40, tracker.ticket.check R3), in this order:
 * HashiCorp Vault (address, path and field from the settings, the Vault token from VAULT_TOKEN), the token file of the project in the
 * app data folder, the environment variable token_env. A token is never written to the repository, the cache, a log, an issue or an answer.
 */
export type TokenSource = 'vault' | 'file' | 'env';
export type TokenResult = { token: string; source: TokenSource } | { reason: string };

export interface TokenOptions {
  dataDir?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const isToken = (r: TokenResult): r is { token: string; source: TokenSource } => 'token' in r;
const VAULT_TIMEOUT_MS = 5_000;

/** A value of a Vault secret, or why there is none; the answer of Vault is not passed on */
async function fromVault(vault: NonNullable<TrackerConfig['vault']>, options: TokenOptions): Promise<string | { note: string }> {
  const env = options.env ?? process.env;
  const vaultToken = env.VAULT_TOKEN?.trim();
  if (!vaultToken) return { note: 'VAULT_TOKEN is not set' };
  const field = vault.field?.trim() || 'token';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? VAULT_TIMEOUT_MS);
  try {
    const res = await (options.fetch ?? fetch)(`${vault.address.replace(/\/+$/, '')}/v1/${vault.path.replace(/^\/+/, '')}`, { headers: { 'x-vault-token': vaultToken }, signal: controller.signal });
    if (!res.ok) return { note: `Vault answered with status ${res.status}` };
    const body = (await res.json()) as { data?: Record<string, unknown> & { data?: Record<string, unknown> } };
    // KV version 2 nests the secret in data.data, version 1 has it in data
    const value = body.data?.data?.[field] ?? body.data?.[field];
    return typeof value === 'string' && value.trim() ? value.trim() : { note: `the secret has no field "${field}"` };
  } catch {
    return { note: 'Vault is unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveToken(tracker: TrackerConfig, projectId: string, options: TokenOptions = {}): Promise<TokenResult> {
  const env = options.env ?? process.env;
  const notes: string[] = [];
  if (tracker.vault?.address && tracker.vault.path) {
    const got = await fromVault(tracker.vault, options);
    if (typeof got === 'string') return { token: got, source: 'vault' };
    notes.push(`Vault: ${got.note}`);
  }
  const file = tokenFile(projectId, options.dataDir ?? appDataDir(env));
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    if (text) return { token: text, source: 'file' };
    notes.push('token file: empty');
  } catch {
    notes.push('token file: none');
  }
  const name = tracker.token_env?.trim();
  if (name) {
    const value = env[name]?.trim();
    if (value) return { token: value, source: 'env' };
    notes.push(`environment variable ${name}: not set`);
  }
  return { reason: `no token (${notes.join('; ')})` };
}

/** Keeps a token the user typed in the token file of the project: mode 0600, in the app data folder only */
export function saveToken(projectId: string, token: string, dir: string = appDataDir()): void {
  const value = token.trim();
  if (!value) throw new Error('The token is empty');
  const file = tokenFile(projectId, dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/** Removes the token file (the token typed in the section is forgotten) */
export function removeToken(projectId: string, dir: string = appDataDir()): void {
  fs.rmSync(tokenFile(projectId, dir), { force: true });
}

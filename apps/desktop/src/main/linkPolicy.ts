/**
 * Where a link of the window may go (PRODUCTCREATOR-50). The app is one page with a hash route: moving inside it
 * is the router's job.
 * - `app`: the app's own page (same document, any hash): a reload of the app; never opened in a browser
 * - `external`: a link out of the app (http, https, mailto), opened in the browser
 * - `deny`: everything else (other files, other schemes), refused
 */
export type LinkDecision = 'app' | 'external' | 'deny';

const documentOf = (u: URL) => `${u.protocol}//${u.host}${u.pathname}`;

export function linkPolicy(url: string, appUrl: string): LinkDecision {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return 'deny';
  }
  let app: URL | null = null;
  try {
    app = new URL(appUrl);
  } catch {
    // keep app = null: the app link is then treated as unresolvable
  }
  if (app && documentOf(app) === documentOf(target)) return 'app';
  if (target.protocol === 'mailto:') return 'external';
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return 'deny';
  // another page of the dev server is not a link out of the app either
  if (app && app.origin === target.origin) return 'deny';
  return 'external';
}

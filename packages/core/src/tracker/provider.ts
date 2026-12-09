import { unsupportedKind } from './config';
import type { TrackerProvider } from './types';
import { youtrackProvider } from './youtrack';

export { TrackerError, type QueryOptions, type TicketAnswer, type TrackerProvider } from './types';

const PROVIDERS: Record<string, TrackerProvider> = { youtrack: youtrackProvider };

/** The provider of a kind; an unknown kind is an error that names the supported ones */
export function providerFor(kind: string, providers: Record<string, TrackerProvider> = PROVIDERS): TrackerProvider {
  const provider = providers[kind];
  if (!provider) throw new Error(unsupportedKind(kind));
  return provider;
}

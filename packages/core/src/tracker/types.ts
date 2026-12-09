import type { TrackerConfig } from '../project/model';

/**
 * The provider of a tracker kind (PRODUCTCREATOR-40, tracker.ticket.check R2): for a list of keys it says whether each key
 * exists and whether it is resolved. The check splits the keys into batches of `batchSize` and knows nothing else of the tracker.
 */
export interface TicketAnswer {
  /** Keys the tracker has, with whether each is resolved; a key that is not here does not exist */
  found: Map<string, { resolved: boolean }>;
}

export interface QueryOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface TrackerProvider {
  kind: string;
  /** Most keys of one call */
  batchSize: number;
  /** Keys this tracker can look up (the others are not checked) */
  isKey(key: string): boolean;
  query(config: TrackerConfig, token: string, keys: string[], options?: QueryOptions): Promise<TicketAnswer>;
  /** One call that shows the server answers and takes the token; no key is asked */
  ping(config: TrackerConfig, token: string, options?: QueryOptions): Promise<void>;
}

/** The tracker did not give an answer: `reason` is told to the user and never holds the token */
export class TrackerError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'TrackerError';
  }
}


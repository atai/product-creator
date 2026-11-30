import logger from './logger';

/**
 * Problems the core finds while it works and the host should know about (PRODUCTCREATOR-62): the core reports
 * them here, the host decides where they go (the desktop app sends them to its error reporting). Only kinds,
 * sizes and limits: never catalog content or ids. Without a host reporter they are logged.
 */
export interface AgentSpecOverBudget {
  code: 'agent_spec_over_budget';
  /** Kind of chunk: feature, business_object, workflow, stream, change, diagram, manifest */
  kind: string;
  bytes: number;
  budget: number;
  /** How many chunks of this kind are over the budget */
  count: number;
}
export type CoreProblem = AgentSpecOverBudget;

let reporter: (problem: CoreProblem) => void = (problem) => logger.warn('Core problem', { ...problem });

/** Sets the reporter of the host; returns the one it replaces */
export function setProblemReporter(report: (problem: CoreProblem) => void): (problem: CoreProblem) => void {
  const previous = reporter;
  reporter = report;
  return previous;
}

export function reportProblem(problem: CoreProblem): void {
  try {
    reporter(problem);
  } catch (error) {
    logger.error('Problem reporter failed', { error });
  }
}

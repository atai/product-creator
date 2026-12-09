/**
 * What serves a goal of the product (PRODUCTCREATOR-71, project.goals.edit): a feature serves the goals it names and,
 * as a step of a stage, the goals of the stream; a business object serves the goals of the features that use it.
 * The Goals page and the goal filter of the lists of features and business objects read the same rules from here.
 */
import type { BusinessObject, Feature, Stream } from '@pc/core/types';

type FeatureLike = Pick<Feature, 'id' | 'goals' | 'objects'>;
type StreamLike = Pick<Stream, 'stream' | 'goals' | 'stages'>;
type ObjectLike = Pick<BusinessObject, 'id'> & { childObjects?: ObjectLike[] };

export interface GoalUsage {
  /** Features that serve the goal: their own or through a stream */
  features: string[];
  /** Streams that name the goal */
  streams: string[];
  /** Business objects that the features of the goal use */
  objects: string[];
}

/** Goals a feature serves: its own and those of the streams that have it in a stage */
export function featureGoalIds(feature: FeatureLike, streams: readonly StreamLike[]): string[] {
  const ids = new Set(feature.goals ?? []);
  for (const stream of streams) {
    if (stream.stages?.some((stage) => stage.features?.includes(feature.id))) for (const g of stream.goals ?? []) ids.add(g);
  }
  return [...ids];
}

/** The features that serve a goal, in the order given */
export function featuresOfGoal<F extends FeatureLike>(features: readonly F[], streams: readonly StreamLike[], goal: string): F[] {
  return features.filter((f) => featureGoalIds(f, streams).includes(goal));
}

/** Ids of the business objects the features of a goal use */
export function objectIdsOfGoal(features: readonly FeatureLike[], streams: readonly StreamLike[], goal: string): Set<string> {
  const ids = new Set<string>();
  for (const f of featuresOfGoal(features, streams, goal)) for (const o of f.objects ?? []) ids.add(o.id);
  return ids;
}

const hasUsed = (object: ObjectLike, used: ReadonlySet<string>): boolean => used.has(object.id) || (object.childObjects ?? []).some((c) => hasUsed(c, used));

/** The goal filter of the list of business objects: an object matches when a feature of the goal uses it (a parent also when a child is used) */
export function objectsOfGoal<O extends ObjectLike>(objects: readonly O[], features: readonly FeatureLike[], streams: readonly StreamLike[], goal: string): O[] {
  const used = objectIdsOfGoal(features, streams, goal);
  return objects.filter((o) => hasUsed(o, used));
}

/** For each goal: its features, streams and business objects */
export function goalUsage(goalIds: readonly string[], features: readonly FeatureLike[], streams: readonly StreamLike[]): Record<string, GoalUsage> {
  const out: Record<string, GoalUsage> = {};
  for (const goal of goalIds) {
    out[goal] = {
      features: featuresOfGoal(features, streams, goal).map((f) => f.id),
      streams: streams.filter((s) => s.goals?.includes(goal)).map((s) => s.stream),
      objects: [...objectIdsOfGoal(features, streams, goal)],
    };
  }
  return out;
}

/** Entries that name a goal themselves (a feature or a stream with it in `goals`): what a deletion of the goal leaves without it */
export function entriesNamingGoal(goal: string, features: readonly FeatureLike[], streams: readonly StreamLike[]): { features: string[]; streams: string[] } {
  return { features: features.filter((f) => f.goals?.includes(goal)).map((f) => f.id), streams: streams.filter((s) => s.goals?.includes(goal)).map((s) => s.stream) };
}

/** The next id of a new goal: G<n> after the highest number in use, so ids stay unique */
export function nextGoalId(ids: readonly string[]): string {
  return `G${Math.max(0, ...ids.map((id) => Number(/^G(\d+)$/.exec(id)?.[1]) || 0)) + 1}`;
}

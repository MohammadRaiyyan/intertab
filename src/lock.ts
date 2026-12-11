const LOCK_PREFIX = "intertab-lock:";

/**
 * Runs `task` while no other tab is running a task under the same `name`.
 * Tabs that call at the same time take turns, and each runs its own task.
 *
 * To do something once rather than once per tab, have the task first check
 * whether a tab that went before it has already done the work.
 *
 * Resolves or rejects with whatever `task` does. It rests on the Web Locks
 * API; where a browser lacks it, the task simply runs.
 */
export function runExclusive<TResult>(
  name: string,
  task: () => TResult | Promise<TResult>,
): Promise<TResult> {
  const locks = globalThis.navigator?.locks;

  if (locks === undefined) return Promise.resolve().then(task);

  return locks.request(LOCK_PREFIX + name, task) as Promise<TResult>;
}

/**
 * The part of the Web Locks API the library uses, with the browser's
 * semantics: one holder per name, and the rest granted in the order they
 * asked. Tests use it instead of the host's, which older Node.js lacks.
 */
export function createLocks(): Pick<LockManager, "request" | "query"> {
  const held = new Set<string>();
  const waiting = new Map<string, Array<() => void>>();

  const request = <TResult>(name: string, task: () => TResult): Promise<Awaited<TResult>> =>
    new Promise((resolve, reject) => {
      // As in a browser, the lock passes on before the request's promise settles.
      const release = (): void => {
        const next = waiting.get(name)?.shift();
        if (next === undefined) held.delete(name);
        else next();
      };

      const grant = (): void => {
        held.add(name);
        Promise.resolve()
          .then(task)
          .then(
            (result) => {
              release();
              resolve(result as Awaited<TResult>);

              return undefined;
            },
            (error: unknown) => {
              release();
              reject(error);
            },
          );
      };

      if (held.has(name)) waiting.set(name, [...(waiting.get(name) ?? []), grant]);
      else grant();
    });

  return {
    request: request as LockManager["request"],
    query: () => Promise.resolve({ held: Array.from(held, (name) => ({ name })), pending: [] }),
  } as Pick<LockManager, "request" | "query">;
}

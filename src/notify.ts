/** Calls every listener even when one throws, then surfaces what was thrown. */
export function notify<TArguments extends unknown[]>(
  listeners: Iterable<(...values: TArguments) => void>,
  ...values: TArguments
): void {
  const errors: unknown[] = [];

  // Copied first, so a listener that subscribes or unsubscribes mid-way
  // affects the next delivery rather than this one.
  for (const listener of Array.from(listeners)) {
    try {
      listener(...values);
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 0) return;

  throw errors.length === 1 ? errors[0] : new AggregateError(errors, "Several listeners threw.");
}

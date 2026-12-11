const LOCK_PREFIX = "intertab:";

/**
 * Makes exactly one tab the leader for `name`, for work that must not be
 * duplicated: holding a WebSocket, polling, refreshing a token.
 *
 * `onElected` runs when this tab becomes the leader, which may be much later:
 * a waiting tab takes over when the leader closes, crashes or resigns. It may
 * return a cleanup function, which runs when this tab resigns.
 *
 * Returns the function that resigns. Leadership rests on the Web Locks API;
 * where a browser lacks it, every tab leads, as if this function were absent.
 */
export function electLeader(name: string, onElected: () => void | (() => void)): () => void {
  let resigned = false;
  let stepDown: void | (() => void);
  let releaseLock: (() => void) | undefined;

  const takeOffice = (): Promise<void> | undefined => {
    // A tab that resigned while waiting still reaches the front of the queue;
    // it declines, and the lock passes straight to the next tab.
    if (resigned) return undefined;

    stepDown = onElected();

    // The lock, and so the leadership, is held until this settles.
    return new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
  };

  const locks = globalThis.navigator?.locks;

  if (locks === undefined) {
    void takeOffice();
  } else {
    void locks.request(LOCK_PREFIX + name, takeOffice);
  }

  return () => {
    if (resigned) return;

    resigned = true;
    releaseLock?.();
    if (typeof stepDown === "function") stepDown();
  };
}

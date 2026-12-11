/** One open line to the other contexts listening on the same channel name. */
export interface Connection {
  /** Delivers `packet` to every other context. Never to this one. */
  send: (packet: unknown) => void;
  close: () => void;
}

/**
 * Carries packets between contexts. Implement this to route a channel over
 * anything else: a SharedWorker, `postMessage` to an iframe, a WebSocket.
 */
export type Transport = (name: string, receive: (packet: unknown) => void) => Connection;

const STORAGE_KEY_PREFIX = "intertab:";

/** The native `BroadcastChannel`. Packets are structured-cloned. */
export const broadcastChannelTransport: Transport = (name, receive) => {
  const channel: BroadcastChannel & { unref?: () => void } = new BroadcastChannel(name);

  // Server runtimes keep the process alive for an open channel; a channel
  // opened during server rendering must not hold up its exit.
  channel.unref?.();

  channel.addEventListener("message", (event: MessageEvent<unknown>) => {
    receive(event.data);
  });

  return {
    send: (packet) => channel.postMessage(packet),
    close: () => channel.close(),
  };
};

/**
 * `storage` events on `localStorage`, for browsers without `BroadcastChannel`.
 * Packets travel as JSON, so they must be JSON-serializable.
 */
export const storageTransport: Transport = (name, receive) => {
  const key = STORAGE_KEY_PREFIX + name;
  const storage = globalThis.localStorage;

  const onStorage = (event: StorageEvent): void => {
    if (event.storageArea !== storage || event.key !== key || event.newValue === null) return;

    let packet: unknown;

    try {
      packet = JSON.parse(event.newValue);
    } catch {
      return;
    }

    receive(packet);
  };

  // WebKit delivers storage events only to a document that has read from the
  // storage area, so a tab that only ever listens must read once to be heard.
  storage.getItem(key);
  globalThis.addEventListener("storage", onStorage);

  return {
    send: (packet) => {
      storage.setItem(key, JSON.stringify(packet));
      // Removing the key makes the next write a change even when the packet is
      // identical, and leaves nothing behind in the user's storage.
      storage.removeItem(key);
    },
    close: () => globalThis.removeEventListener("storage", onStorage),
  };
};

/** Sends nowhere and receives nothing. */
export const silentTransport: Transport = () => ({
  send: () => {},
  close: () => {},
});

/**
 * Picks the best transport the current environment supports, falling back to
 * silence where there is none, such as a browser with storage blocked.
 */
export const autoTransport: Transport = (name, receive) => detectTransport()(name, receive);

function detectTransport(): Transport {
  if (typeof globalThis.BroadcastChannel === "function") return broadcastChannelTransport;

  try {
    if (
      typeof globalThis.addEventListener === "function" &&
      typeof globalThis.localStorage.setItem === "function"
    ) {
      return storageTransport;
    }
  } catch {
    // `localStorage` throws when the browser blocks site data, and reading
    // from it throws where it does not exist at all.
  }

  return silentTransport;
}

import { type ChannelOptions, openChannel } from "./channel.ts";
import { notify } from "./notify.ts";
import { tabId } from "./tab-id.ts";

export interface SharedValue<TValue> {
  /** The current value, as far as this tab knows. */
  get: () => TValue;
  /** Changes the value in every tab. */
  set: (value: TValue) => void;
  /** Calls `listener` whenever the value changes, here or elsewhere. Returns the unsubscribe function. */
  subscribe: (listener: (value: TValue) => void) => () => void;
  /** Stops following the other tabs. */
  close: () => void;
}

export interface SharedValueOptions extends Pick<ChannelOptions, "transport"> {
  /**
   * Keeps the value in `localStorage`, so it outlives the last tab. The value
   * must then be JSON-friendly. Where storage is unavailable the value is
   * shared as usual, just not kept.
   */
  persist?: boolean;
}

/** A value with the version and author that order it against other writes. */
interface Written {
  kind: "value";
  value: unknown;
  version: number;
  author: string;
}

type Sync = { kind: "hello" } | Written;

const STORAGE_PREFIX = "intertab-value:";

/**
 * A value every tab agrees on. A tab that opens later asks the others and
 * catches up, so it starts from the current value rather than `initial`.
 *
 * `get` and `subscribe` fit `useSyncExternalStore` and its equivalents in
 * other frameworks as they are. The value lives in the open tabs only: once
 * the last one closes it is gone, unless `persist` is set.
 *
 * When two tabs set it at the same moment, every tab settles on the same one.
 */
export function shareValue<TValue>(
  name: string,
  initial: TValue,
  options: SharedValueOptions = {},
): SharedValue<TValue> {
  const listeners = new Set<(value: TValue) => void>();
  const channel = openChannel<Sync>(name, { ...options, accept: isSync });
  const persist = options.persist === true;
  const storageKey = STORAGE_PREFIX + name;
  const kept = persist ? readKept(storageKey) : undefined;

  let value = kept === undefined ? initial : (kept.value as TValue);
  // A version and its author order every write the same way in every tab.
  let version = kept?.version ?? 0;
  let author = kept?.author ?? tabId;

  const written = (): Written => ({ kind: "value", value, version, author });

  /** Every tab keeps the write it settles on, so storage settles with them. */
  const settle = (): void => {
    if (persist) keep(storageKey, written());
    notify(listeners, value);
  };

  channel.subscribe((message) => {
    if (message.kind === "hello") {
      if (version > 0) channel.post(written());
      return;
    }

    const isNewer =
      message.version > version || (message.version === version && message.author > author);
    if (!isNewer) return;

    value = message.value as TValue;
    version = message.version;
    author = message.author;
    settle();
  });

  channel.post({ kind: "hello" });

  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;

      value = next;
      version += 1;
      author = tabId;
      channel.post(written());
      settle();
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    close: channel.close,
  };
}

function readKept(key: string): Written | undefined {
  try {
    // A missing item is `null`, which `JSON.parse` reads as the JSON null.
    const kept: unknown = JSON.parse(globalThis.localStorage.getItem(key) as string);

    if (isSync(kept) && (kept as Sync).kind === "value") return kept as Written;
  } catch {
    // Storage is blocked or absent, or holds something that is not ours.
  }

  return undefined;
}

function keep(key: string, written: Written): void {
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(written));
  } catch {
    // Storage is blocked, absent or full: the value is still shared, just not kept.
  }
}

function isSync(message: unknown): boolean {
  if (typeof message !== "object" || message === null || !("kind" in message)) return false;
  if (message.kind === "hello") return true;

  return (
    message.kind === "value" &&
    "version" in message &&
    typeof message.version === "number" &&
    "author" in message &&
    typeof message.author === "string"
  );
}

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

export type SharedValueOptions = Pick<ChannelOptions, "transport">;

type Sync = { kind: "hello" } | { kind: "value"; value: unknown; version: number; author: string };

/**
 * A value every tab agrees on. A tab that opens later asks the others and
 * catches up, so it starts from the current value rather than `initial`.
 *
 * `get` and `subscribe` fit `useSyncExternalStore` and its equivalents in
 * other frameworks as they are. The value lives in the open tabs only: once
 * the last one closes it is gone, so persist it yourself if it must survive.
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
  let value = initial;
  // A version and its author order every write the same way in every tab.
  let version = 0;
  let author = tabId;

  const announce = (): void => channel.post({ kind: "value", value, version, author });

  channel.subscribe((message) => {
    if (message.kind === "hello") {
      if (version > 0) announce();
      return;
    }

    const isNewer =
      message.version > version || (message.version === version && message.author > author);
    if (!isNewer) return;

    value = message.value as TValue;
    version = message.version;
    author = message.author;
    notify(listeners, value);
  });

  channel.post({ kind: "hello" });

  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;

      value = next;
      version += 1;
      author = tabId;
      announce();
      notify(listeners, value);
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

import { tabId } from "./tab-id.ts";
import { autoTransport, type Transport } from "./transport.ts";

export interface MessageMeta {
  /** The `tabId` of the context that posted the message. */
  readonly from: string;
}

export type Listener<TMessage> = (message: TMessage, meta: MessageMeta) => void;

export interface Channel<TMessage> {
  /** Sends `message` to every other context on this channel. No-op once closed. */
  post: (message: TMessage) => void;
  /** Listens for messages from other contexts. Returns the unsubscribe function. */
  subscribe: (listener: Listener<TMessage>) => () => void;
  /** Releases the channel; its listeners are never called again. Safe to call twice. */
  close: () => void;
}

export interface ChannelOptions {
  /** How messages travel. Defaults to `autoTransport`. */
  transport?: Transport;
}

interface Packet {
  from: string;
  data: unknown;
}

/**
 * Opens a typed channel shared by every context that uses the same `name`.
 *
 * A context never hears itself: messages posted from this tab are not
 * delivered to any channel in this tab, whichever instance posted them.
 *
 * `TMessage` describes what this build posts. A tab still running an older
 * build may post something else, so validate in the listener when the message
 * shape has changed between releases.
 */
export function openChannel<TMessage>(
  name: string,
  options: ChannelOptions = {},
): Channel<TMessage> {
  const listeners = new Set<Listener<TMessage>>();
  const transport = options.transport ?? autoTransport;
  let open = true;

  const connection = transport(name, (packet) => {
    if (!open || !isPacket(packet) || packet.from === tabId) return;

    notify([...listeners], packet.data as TMessage, { from: packet.from });
  });

  return {
    post: (message) => {
      if (!open) return;

      const packet: Packet = { from: tabId, data: message };
      connection.send(packet);
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    close: () => {
      if (!open) return;

      open = false;
      connection.close();
    },
  };
}

function isPacket(value: unknown): value is Packet {
  return (
    typeof value === "object" && value !== null && "from" in value && typeof value.from === "string"
  );
}

/** Runs every listener even when one throws, then surfaces what was thrown. */
function notify<TMessage>(
  listeners: Listener<TMessage>[],
  message: TMessage,
  meta: MessageMeta,
): void {
  const errors: unknown[] = [];

  for (const listener of listeners) {
    try {
      listener(message, meta);
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 0) return;

  throw errors.length === 1
    ? errors[0]
    : new AggregateError(errors, "Several channel listeners threw.");
}

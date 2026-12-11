import { notify } from "./notify.ts";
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
  /**
   * Decides whether an incoming message is one this build understands.
   * Messages it rejects are dropped before any listener sees them, which is
   * how a tab protects itself from tabs still running an older build.
   */
  accept?: (message: unknown) => boolean;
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
 * build may post something else; pass `accept` to drop what you cannot read.
 */
export function openChannel<TMessage>(
  name: string,
  options: ChannelOptions = {},
): Channel<TMessage> {
  const listeners = new Set<Listener<TMessage>>();
  const transport = options.transport ?? autoTransport;
  const accept = options.accept;
  let open = true;

  const connection = transport(name, (packet) => {
    if (!open || !isPacket(packet) || packet.from === tabId) return;
    if (accept !== undefined && !accept(packet.data)) return;

    notify(listeners, packet.data as TMessage, { from: packet.from });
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

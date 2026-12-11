import { type ChannelOptions, type MessageMeta, openChannel } from "./channel.ts";
import { tabId } from "./tab-id.ts";

type Exchange =
  | { kind: "ask"; id: string; body: unknown }
  | { kind: "reply"; id: string; body: unknown };

export type ExchangeOptions = Pick<ChannelOptions, "transport">;

export interface AskOptions extends ExchangeOptions {
  /** How long to wait for a reply, in milliseconds. Defaults to 1000. */
  timeout?: number;
}

export type Responder<TRequest, TResponse> = (
  request: TRequest,
  meta: MessageMeta,
) => TResponse | undefined | Promise<TResponse | undefined>;

const DEFAULT_TIMEOUT = 1000;

let asked = 0;

/**
 * Asks the other tabs a question and resolves with the first reply, or with
 * `undefined` when no tab replies in time. Nobody answering is an ordinary
 * outcome — this may be the only tab open — so it does not reject.
 */
export function ask<TRequest, TResponse>(
  name: string,
  request: TRequest,
  options: AskOptions = {},
): Promise<TResponse | undefined> {
  const channel = openChannel<Exchange>(name, { ...options, accept: isExchange });
  asked += 1;
  const id = `${tabId}:${asked}`;

  return new Promise((resolve) => {
    const settle = (response: TResponse | undefined): void => {
      clearTimeout(timer);
      channel.close();
      resolve(response);
    };
    const timer = setTimeout(settle, options.timeout ?? DEFAULT_TIMEOUT, undefined);

    channel.subscribe((message) => {
      if (message.kind === "reply" && message.id === id) settle(message.body as TResponse);
    });
    channel.post({ kind: "ask", id, body: request });
  });
}

/**
 * Answers questions other tabs `ask` under `name`. Return `undefined` to stay
 * silent and leave the question to another tab. Returns the function that
 * stops answering.
 */
export function answer<TRequest, TResponse>(
  name: string,
  respond: Responder<TRequest, TResponse>,
  options: ExchangeOptions = {},
): () => void {
  const channel = openChannel<Exchange>(name, { ...options, accept: isExchange });

  channel.subscribe((message, meta) => {
    if (message.kind !== "ask") return;

    void Promise.resolve(respond(message.body as TRequest, meta)).then((body) => {
      if (body !== undefined) channel.post({ kind: "reply", id: message.id, body });

      return undefined;
    });
  });

  return channel.close;
}

/** Enough to read `kind` and `id` safely; each side then acts only on its own kind. */
function isExchange(message: unknown): boolean {
  return (
    typeof message === "object" &&
    message !== null &&
    "id" in message &&
    typeof message.id === "string"
  );
}

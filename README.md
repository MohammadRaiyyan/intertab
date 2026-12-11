# intertab

Tiny, typed messaging between browser tabs.

- **Small.** Under 1 kB minified and compressed, zero dependencies.
- **Typed.** One generic describes every message on a channel.
- **Framework-agnostic.** No React, no store, no router. Plain functions.
- **Never hears itself.** A tab does not receive its own messages, so there is no "is this from me?" check to write.
- **Works where `BroadcastChannel` does not.** Falls back to `localStorage` events, and to a safe no-op during server rendering or when storage is blocked.
- **Pluggable.** Route a channel over anything by writing a small transport.

## Install

```sh
npm install intertab
```

## Usage

```ts
import { openChannel } from "intertab";

type SessionChange = { kind: "signed-in"; userId: string } | { kind: "signed-out" };

const session = openChannel<SessionChange>("session");

// In the tab where the user signs out:
session.post({ kind: "signed-out" });

// In every other tab:
const unsubscribe = session.subscribe((change, meta) => {
  if (change.kind === "signed-out") redirectToLogin();
  console.log(`sent by tab ${meta.from}`);
});

// When you are done:
unsubscribe();
session.close();
```

### With React

There is no adapter because none is needed:

```ts
useEffect(() => {
  const channel = openChannel<SessionChange>("session");
  channel.subscribe(onSessionChange);

  return () => channel.close();
}, [onSessionChange]);
```

## API

### `openChannel<TMessage>(name, options?)`

Opens a channel shared by every tab, iframe and worker of the same origin that uses the same `name`.

| Option      | Default         | Description          |
| ----------- | --------------- | -------------------- |
| `transport` | `autoTransport` | How messages travel. |

Returns a `Channel<TMessage>`:

| Method                | Description                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `post(message)`       | Sends `message` to every other context. Does nothing once the channel is closed.          |
| `subscribe(listener)` | Calls `listener(message, { from })` for each incoming message. Returns an unsubscribe fn. |
| `close()`             | Releases the channel; its listeners are never called again. Safe to call more than once.  |

If a listener throws, the remaining listeners still run and the error is rethrown afterwards (as an `AggregateError` when several throw).

### `tabId`

The id this context stamps on what it posts. Receivers see it as `meta.from`.

### Transports

| Transport                   | Carries messages over                                                 |
| --------------------------- | --------------------------------------------------------------------- |
| `autoTransport`             | The first of the three below that the environment supports.           |
| `broadcastChannelTransport` | The native `BroadcastChannel`. Messages are structured-cloned.        |
| `storageTransport`          | `storage` events on `localStorage`. Messages must be JSON-friendly.   |
| `silentTransport`           | Nothing. Useful in tests and anywhere messaging should be turned off. |

A transport is one function, so you can write your own for a `SharedWorker`, an iframe, a WebSocket, or a test:

```ts
import { openChannel, type Transport } from "intertab";

const workerTransport: Transport = (name, receive) => {
  const worker = new SharedWorker("/relay.js", { name });
  worker.port.onmessage = (event) => receive(event.data);

  return {
    send: (packet) => worker.port.postMessage(packet),
    close: () => worker.port.close(),
  };
};

const channel = openChannel<string>("chat", { transport: workerTransport });
```

`send` must deliver the packet to every _other_ context. Treat the packet as opaque.

## Good to know

- **Keep messages JSON-friendly** if you support browsers that need the storage fallback. `Date`, `Map` and friends survive `BroadcastChannel` but not `localStorage`.
- **Tabs can run different builds.** A tab opened before your last deploy may post an older message shape. `TMessage` describes what this build sends, so validate in the listener when the shape has changed.
- **Same origin only.** Both built-in transports are scoped to the origin by the browser.
- **Server rendering is safe.** Opening a channel on the server does not throw and does not keep the process alive.

## Browser support

Every browser with `BroadcastChannel` (Chrome 54, Firefox 38, Safari 15.4) natively, and older ones through the storage fallback. The published code is ES2022.

## Contributing

```sh
pnpm install
pnpm run check          # format, lint, types, tests with 100% coverage, build, package and size checks
pnpm run test:browser   # real tabs in Chromium, Firefox and WebKit (needs `pnpm exec playwright install`)
pnpm run test:mutation  # every mutation of the source must be caught by a test
```

Changes that affect users need a changeset: run `pnpm changeset` and commit the file it creates. Merging the "Version Packages" pull request that follows publishes the release.

## License

[MIT](./LICENSE)

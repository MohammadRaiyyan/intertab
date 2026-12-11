# intertab

Tiny, typed messaging between browser tabs — and the things you build on it: shared state, leader election, request/response.

- **Small.** The core is under 1 kB minified and compressed. Zero dependencies.
- **Typed.** One generic describes every message on a channel.
- **Framework-agnostic.** No React, no store, no router. Plain functions that fit all of them.
- **Never hears itself.** A tab does not receive its own messages, so there is no "is this from me?" check to write.
- **Works where `BroadcastChannel` does not.** Falls back to `localStorage` events, and to a safe no-op on the server or when storage is blocked.
- **Tree-shakeable.** Every feature beyond the core is a separate import; you ship only what you use.

## Install

```sh
npm install intertab
```

## What is in the box

| Import             | What it gives you                                              | Size with the core |
| ------------------ | -------------------------------------------------------------- | ------------------ |
| `intertab`         | `openChannel` — typed messages between tabs                    | 0.65 kB            |
| `intertab/shared`  | `shareValue` — one value every tab agrees on                   | 0.83 kB            |
| `intertab/request` | `ask` / `answer` — put a question to the other tabs            | 0.83 kB            |
| `intertab/leader`  | `electLeader` — exactly one tab does the work                  | 0.16 kB (alone)    |
| `intertab/window`  | `windowTransport` — reach an iframe or popup on another origin | 0.19 kB (alone)    |

Sizes are minified and Brotli-compressed, and are enforced in CI.

## Channels

```ts
import { openChannel } from "intertab";

type SessionChange = { kind: "signed-in" } | { kind: "signed-out" };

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

### Guarding against other builds

Tabs stay open across deploys, so a tab on last week's build may post a message this build cannot read. `accept` drops those before any listener sees them:

```ts
const session = openChannel<SessionChange>("session", {
  accept: (message) => schema.safeParse(message).success, // or any check you like
});
```

When you change a message's shape, also consider changing the channel's name (`"session:v2"`), so the two builds never talk at all.

### `openChannel<TMessage>(name, options?)`

| Option      | Default         | Description                                                           |
| ----------- | --------------- | --------------------------------------------------------------------- |
| `transport` | `autoTransport` | How messages travel.                                                  |
| `accept`    | accept all      | Returns whether an incoming message is one this build can understand. |

| Method                | Description                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `post(message)`       | Sends `message` to every other context. Does nothing once the channel is closed.          |
| `subscribe(listener)` | Calls `listener(message, { from })` for each incoming message. Returns an unsubscribe fn. |
| `close()`             | Releases the channel; its listeners are never called again. Safe to call more than once.  |

If a listener throws, the remaining listeners still run and the error is rethrown afterwards (as an `AggregateError` when several throw).

`tabId`, also exported, is the id this context stamps on what it posts. Receivers see it as `meta.from`.

## Shared state

A value every tab agrees on. A tab opened later asks the others and catches up, so it starts from the current value rather than the initial one.

```ts
import { shareValue } from "intertab/shared";

const theme = shareValue<"light" | "dark">("theme", "light");

theme.get(); // "light"
theme.set("dark"); // every tab now has "dark"
theme.subscribe((value) => applyTheme(value)); // here or elsewhere
```

`get` and `subscribe` are exactly what stores and frameworks expect:

```ts
// React
const value = useSyncExternalStore(theme.subscribe, theme.get, () => "light");

// Zustand — keep an existing store equal in every tab
const shared = shareValue("count", useCounter.getState().count);
shared.subscribe((count) => useCounter.setState({ count }));
useCounter.subscribe((state) => shared.set(state.count));
```

When two tabs set the value at the same moment, every tab settles on the same one. The value lives in the open tabs only: once the last tab closes it is gone, so persist it yourself if it must survive.

## Leader election

For work that must happen in exactly one tab: holding a WebSocket, polling, refreshing a token.

```ts
import { electLeader } from "intertab/leader";

const resign = electLeader("live-updates", () => {
  const socket = new WebSocket(url);

  return () => socket.close(); // runs when this tab resigns
});
```

The callback runs when this tab becomes the leader, which may be much later: a waiting tab takes over when the leader closes, crashes or resigns. It is built on the Web Locks API; in a browser without it, every tab leads.

## Request and response

```ts
import { answer, ask } from "intertab/request";

// In any tab that can help:
answer<void, string>("fresh-token", () => (isFresh(token) ? token : undefined));

// In a tab that needs it:
const token = await ask<void, string>("fresh-token", undefined, { timeout: 500 });
if (token === undefined) await refreshToken(); // nobody had one
```

`ask` resolves with the first reply, or with `undefined` when no tab replies in time — being the only tab open is an ordinary outcome, not an error. A responder returns `undefined` to stay silent and leave the question to another tab.

## Transports

| Transport                      | Carries messages over                                                      |
| ------------------------------ | -------------------------------------------------------------------------- |
| `autoTransport`                | The first of the three below that the environment supports.                |
| `broadcastChannelTransport`    | The native `BroadcastChannel`. Messages are structured-cloned.             |
| `storageTransport`             | `storage` events on `localStorage`. Messages must be JSON-friendly.        |
| `silentTransport`              | Nothing. Useful in tests and anywhere messaging should be turned off.      |
| `windowTransport(win, origin)` | `postMessage` to one other window, across origins. From `intertab/window`. |

Every feature accepts a `transport`, so shared state or request/response can run across an iframe boundary too:

```ts
import { openChannel } from "intertab";
import { windowTransport } from "intertab/window";

// In the page:
const widget = openChannel<WidgetEvent>("widget", {
  transport: windowTransport(iframe.contentWindow, "https://widget.example"),
});

// In the iframe:
const host = openChannel<WidgetEvent>("widget", {
  transport: windowTransport(window.parent, "https://app.example"),
});
```

`windowTransport` sends only to the origin you name and accepts messages only from that window at that origin.

A transport is one function, so you can write your own for a `SharedWorker`, a WebSocket, or a test:

```ts
import type { Transport } from "intertab";

const workerTransport: Transport = (name, receive) => {
  const worker = new SharedWorker("/relay.js", { name });
  worker.port.onmessage = (event) => receive(event.data);

  return {
    send: (packet) => worker.port.postMessage(packet),
    close: () => worker.port.close(),
  };
};
```

`send` must deliver the packet to every _other_ context. Treat the packet as opaque.

## Recipes

**Sign out everywhere.** Post on a channel when the user signs out; every other tab redirects. See [`examples/react-19-tanstack`](./examples/react-19-tanstack) and [`examples/next-app`](./examples/next-app).

**One WebSocket for all tabs.** The leader holds the socket and relays what arrives; the others only listen.

```ts
const updates = openChannel<Update>("updates");
updates.subscribe(render);

electLeader("updates", () => {
  const socket = new WebSocket(url);
  socket.onmessage = (event) => {
    const update = JSON.parse(event.data) as Update;
    render(update); // the leader does not hear its own post
    updates.post(update);
  };

  return () => socket.close();
});
```

**Refresh a token once, not once per tab.** `ask` the other tabs for a fresh token before calling the server (above).

**Invalidate cached data everywhere.** After a mutation, post the affected keys; each tab invalidates its own query cache.

```ts
const invalidations = openChannel<string[]>("invalidate");
invalidations.subscribe((queryKey) => queryClient.invalidateQueries({ queryKey }));
// after a successful mutation:
invalidations.post(["todos"]);
```

**Keep a cart, a theme or a draft in step.** `shareValue`, bound to whatever store you already use.

## Examples

Each example is the same small app — a counter in that ecosystem's store, shared across tabs, plus a log of plain messages — and each is run by the same Playwright scenarios in real browser tabs.

| Example                                             | Stack                                                       |
| --------------------------------------------------- | ----------------------------------------------------------- |
| [`vanilla`](./examples/vanilla)                     | No framework, no store                                      |
| [`react-18-redux`](./examples/react-18-redux)       | React 18 (StrictMode), Redux Toolkit                        |
| [`react-19-zustand`](./examples/react-19-zustand)   | React 19 (StrictMode), Zustand                              |
| [`react-19-jotai`](./examples/react-19-jotai)       | React 19 (StrictMode), Jotai                                |
| [`react-19-ssr`](./examples/react-19-ssr)           | React 19 rendered on the server and hydrated                |
| [`react-19-tanstack`](./examples/react-19-tanstack) | TanStack Router and Query: session and company change flows |
| [`next-app`](./examples/next-app)                   | Next.js App Router: cookie session checked on the server    |
| [`vue-pinia`](./examples/vue-pinia)                 | Vue 3, Pinia                                                |
| [`vue-ssr`](./examples/vue-ssr)                     | Vue 3 rendered on the server and hydrated                   |
| [`solid-1-store`](./examples/solid-1-store)         | Solid 1, store                                              |
| [`solid-2-store`](./examples/solid-2-store)         | Solid 2, store                                              |
| [`angular-ngrx`](./examples/angular-ngrx)           | Angular (zoneless), NgRx SignalStore                        |

## Testing your own code

In a test, every channel lives in one JavaScript realm, which the library treats as one tab — so a second `openChannel` will not hear the first. To stand in for another tab, post the wire format on a raw `BroadcastChannel`:

```ts
const otherTab = new BroadcastChannel("session");
otherTab.postMessage({ from: "another-tab", data: { kind: "signed-out" } });
```

That wire format, `{ from: string, data: TMessage }`, is stable: tabs running different versions of this library depend on it.

## Good to know

- **Keep messages JSON-friendly** if you support browsers that need the storage fallback. `Date`, `Map` and friends survive `BroadcastChannel` but not `localStorage`.
- **Same origin only**, except through `windowTransport`. The browser scopes `BroadcastChannel` and `localStorage` to the origin.
- **Server rendering is safe.** Opening a channel or a shared value at module scope on the server does not throw and does not keep the process alive. Call `electLeader` from client code only.

## Browser support

Every browser with `BroadcastChannel` (Chrome 54, Firefox 38, Safari 15.4) natively, and older ones through the storage fallback. Leader election needs Web Locks (Chrome 69, Firefox 96, Safari 15.4). The published code is ES2022 and ESM-only.

## Contributing

```sh
pnpm install
pnpm run check          # format, lint, build, types, tests with 100% coverage, package and size checks
pnpm run test:browser   # real tabs in Chromium, Firefox and WebKit (needs `pnpm exec playwright install`)
pnpm run test:next      # the Next.js example
pnpm run test:mutation  # every mutation of the source must be caught by a test
```

Changes that affect users need a changeset: run `pnpm changeset` and commit the file it creates. Merging the "Version Packages" pull request that follows publishes the release.

## License

[MIT](./LICENSE)

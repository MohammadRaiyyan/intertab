# intertab

[![CI](https://github.com/MohammadRaiyyan/intertab/actions/workflows/ci.yml/badge.svg)](https://github.com/MohammadRaiyyan/intertab/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/intertab)](https://www.npmjs.com/package/intertab)
[![license](https://img.shields.io/npm/l/intertab)](./LICENSE)

Tiny, typed messaging between browser tabs — and the things you build on it: shared state, leader election, locks, request/response.

- **Small.** The core is under 1 kB minified and compressed. Zero dependencies.
- **Typed.** One generic describes every message on a channel.
- **Framework-agnostic.** No React, no store, no router. Plain functions that fit all of them.
- **Never hears itself.** A tab does not receive its own messages, so there is no "is this from me?" check to write.
- **Works where `BroadcastChannel` does not.** Falls back to `localStorage` events, and to a safe no-op on the server or when storage is blocked.
- **Tree-shakeable.** Every feature beyond the core is a separate import; you ship only what you use.

## Contents

- [Install](#install)
- [What is in the box](#what-is-in-the-box)
- [Channels](#channels)
- [Shared state](#shared-state)
- [Leader election](#leader-election)
- [Locks](#locks)
- [Request and response](#request-and-response)
- [Transports](#transports)
- [Recipes](#recipes)
- [Examples](#examples)
- [Testing your own code](#testing-your-own-code)
- [How it works](#how-it-works)
- [Good to know](#good-to-know)
- [Browser support](#browser-support)
- [Developing](#developing)

## Install

```sh
npm install intertab
```

The package is ESM-only and ships its own types.

## What is in the box

| Import             | What it gives you                                                  | Size               |
| ------------------ | ------------------------------------------------------------------ | ------------------ |
| `intertab`         | `openChannel` — typed messages between tabs                        | 0.66 kB            |
| `intertab/shared`  | `shareValue` — one value every tab agrees on, optionally persisted | 0.98 kB, with core |
| `intertab/request` | `ask` / `answer` — put a question to the other tabs                | 0.84 kB, with core |
| `intertab/lock`    | `runExclusive` — tabs take turns at a task                         | 0.09 kB            |
| `intertab/leader`  | `electLeader` — exactly one tab does the work                      | 0.16 kB            |
| `intertab/window`  | `windowTransport` — reach an iframe or popup on another origin     | 0.19 kB            |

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

Every tab, iframe and worker of the same origin that opens a channel with the same name is on it.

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
| `transport` | `autoTransport` | How messages travel. See [Transports](#transports).                   |
| `accept`    | accept all      | Returns whether an incoming message is one this build can understand. |

Returns a `Channel<TMessage>`:

| Method                | Description                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `post(message)`       | Sends `message` to every other context. Does nothing once the channel is closed.          |
| `subscribe(listener)` | Calls `listener(message, { from })` for each incoming message. Returns an unsubscribe fn. |
| `close()`             | Releases the channel; its listeners are never called again. Safe to call more than once.  |

If a listener throws, the remaining listeners still run and the error is rethrown afterwards (as an `AggregateError` when several throw).

### `tabId`

The id this context stamps on what it posts. Receivers see it as `meta.from`.

## Shared state

A value every tab agrees on. A tab opened later asks the others and catches up, so it starts from the current value rather than the initial one.

```ts
import { shareValue } from "intertab/shared";

const theme = shareValue<"light" | "dark">("theme", "light");

theme.get(); // "light"
theme.set("dark"); // every tab now has "dark"
theme.subscribe((value) => applyTheme(value)); // called for changes made here or elsewhere
```

Add `persist` and the value also outlives the last tab — a cart, a draft, a preference:

```ts
const cart = shareValue<CartItem[]>("cart", [], { persist: true });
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

The [examples](#examples) show the same binding for Redux, Jotai, Pinia, Solid stores and NgRx.

### `shareValue<TValue>(name, initial, options?)`

| Option      | Default         | Description                                                                                           |
| ----------- | --------------- | ----------------------------------------------------------------------------------------------------- |
| `transport` | `autoTransport` | How messages travel.                                                                                  |
| `persist`   | `false`         | Keeps the value in `localStorage`, so it outlives the last tab. The value must then be JSON-friendly. |

Returns a `SharedValue<TValue>`:

| Method                | Description                                                                          |
| --------------------- | ------------------------------------------------------------------------------------ |
| `get()`               | The current value, as far as this tab knows.                                         |
| `set(value)`          | Changes the value in every tab. Setting the value it already has does nothing.       |
| `subscribe(listener)` | Calls `listener(value)` whenever it changes, here or elsewhere. Returns unsubscribe. |
| `close()`             | Stops following the other tabs.                                                      |

- **Simultaneous writes converge.** When two tabs set the value at the same moment, every tab settles on the same one.
- **Without `persist`, it lives in the open tabs only.** Once the last tab closes it is gone. With `persist`, every tab stores the value it settles on, so storage converges with the tabs; where storage is blocked the value is still shared, just not kept.

## Leader election

For work that must happen in exactly one tab: holding a WebSocket, polling, refreshing a token.

```ts
import { electLeader } from "intertab/leader";

const resign = electLeader("live-updates", () => {
  const socket = new WebSocket(url);

  return () => socket.close(); // runs when this tab resigns
});
```

### `electLeader(name, onElected)`

- `onElected` runs when this tab becomes the leader. That may be much later: a waiting tab takes over when the leader closes, crashes or resigns.
- `onElected` may return a cleanup function, which runs when this tab resigns.
- The return value is the function that resigns. A tab that resigns while still waiting is never elected.

It is built on the Web Locks API. In a browser without it, every tab leads, as if the call were not there.

## Locks

Stops tabs doing the same work at the same time: they take turns, and each runs its own task.

```ts
import { runExclusive } from "intertab/lock";

await runExclusive("outbox", async () => {
  const pending = await readOutbox();
  await send(pending);
  await clearOutbox();
});
```

To do something **once** rather than once per tab, look again after getting the lock — the tab before you may have just done it. Look somewhere every tab reads consistently, such as IndexedDB or your server; `localStorage` can lag a moment behind another tab's write. This is how to refresh a token that expires in five tabs at the same instant:

```ts
const token = await runExclusive("refresh-token", async () => {
  const stored = await readToken();
  if (isFresh(stored)) return stored; // another tab refreshed it while this one waited

  return refreshToken();
});
```

### `runExclusive<TResult>(name, task)`

Runs `task` while no other tab is running a task under the same `name`, and resolves or rejects with whatever `task` does. A failing task releases the lock, so the next tab still gets its turn.

It rests on the Web Locks API. In a browser without it, the task simply runs.

## Request and response

```ts
import { answer, ask } from "intertab/request";

// In any tab that can help:
answer<void, string>("fresh-token", () => (isFresh(token) ? token : undefined));

// In a tab that needs it:
const token = await ask<void, string>("fresh-token", undefined, { timeout: 500 });
if (token === undefined) await refreshToken(); // nobody had one
```

### `ask<TRequest, TResponse>(name, request, options?)`

Resolves with the first reply, or with `undefined` when no tab replies in time. Being the only tab open is an ordinary outcome, so it does not reject.

| Option      | Default         | Description                                    |
| ----------- | --------------- | ---------------------------------------------- |
| `timeout`   | `1000`          | How long to wait for a reply, in milliseconds. |
| `transport` | `autoTransport` | How messages travel.                           |

### `answer<TRequest, TResponse>(name, respond, options?)`

Calls `respond(request, { from })` for each question. It may return a value, a promise, or `undefined` to stay silent and leave the question to another tab. Returns the function that stops answering. Takes the same `transport` option.

## Transports

| Transport                      | Carries messages over                                                      |
| ------------------------------ | -------------------------------------------------------------------------- |
| `autoTransport`                | The first of the next three that the environment supports. The default.    |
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

### Writing your own

A transport is one function, so a channel can run over a `SharedWorker`, a WebSocket, or a fake in a test:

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

**Refresh a token once, not once per tab.** `runExclusive` with a second look, as in [Locks](#locks).

**Borrow what another tab already has.** `ask` the other tabs before calling the server, as in [Request and response](#request-and-response).

**Invalidate cached data everywhere.** After a mutation, post the affected keys; each tab invalidates its own query cache.

```ts
const invalidations = openChannel<string[]>("invalidate");
invalidations.subscribe((queryKey) => queryClient.invalidateQueries({ queryKey }));
// after a successful mutation:
invalidations.post(["todos"]);
```

**Keep a cart, a theme or a draft in step.** `shareValue`, bound to whatever store you already use — with `persist` if it should still be there tomorrow.

## Examples

Most examples are the same small app — a counter in that ecosystem's store, shared across tabs, plus a log of plain messages — and all of those are driven by one set of Playwright scenarios in real browser tabs.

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

[`examples/README.md`](./examples/README.md) explains what each one shows and how to add another. To try them, clone the repository and run:

```sh
pnpm install
pnpm run examples:build
node e2e/server.mjs
```

Then open `http://127.0.0.1:4173/examples/react-19-zustand/` (or any name from the table) in two tabs. The Next.js example has its own server:

```sh
pnpm --filter intertab-example-next-app run build
pnpm --filter intertab-example-next-app run start   # http://127.0.0.1:4174
```

## Testing your own code

In a test, every channel lives in one JavaScript realm, which the library treats as one tab — so a second `openChannel` will not hear the first. To stand in for another tab, post the wire format on a raw `BroadcastChannel`:

```ts
const otherTab = new BroadcastChannel("session");
otherTab.postMessage({ from: "another-tab", data: { kind: "signed-out" } });
```

To hear what your code posts, listen on a raw `BroadcastChannel` the same way and read `event.data.data`.

## How it works

- **The wire format** is `{ from: string, data: TMessage }`: the sender's `tabId` and the message. It is stable, because tabs running different versions of the library depend on it.
- **Self-filtering** uses that `from`. Each JavaScript context generates one `tabId` when the library loads, and drops any packet carrying its own. This is why two channels in the same tab do not hear each other, where two raw `BroadcastChannel` objects would.
- **Transport selection** happens when a channel opens: `BroadcastChannel` if present; otherwise `localStorage` events, where a write followed by an immediate removal reaches the other tabs and leaves nothing behind; otherwise nothing.
- **Shared values** order every write by a version number and, for ties, the author's `tabId`. Every tab applies the same rule, so they converge without a coordinator.
- **Persisted values** are stored with their version and author, so a tab that starts from storage takes part in the same ordering as the tabs already open.
- **Leadership** is a Web Lock held for as long as the tab leads. The browser releases it when the tab goes away, which is what makes takeover reliable even after a crash.

## Good to know

- **Keep messages JSON-friendly** if you support browsers that need the storage fallback. `Date`, `Map` and friends survive `BroadcastChannel` but not `localStorage`.
- **Same origin only**, except through `windowTransport`. The browser scopes `BroadcastChannel` and `localStorage` to the origin.
- **Server rendering is safe.** Opening a channel or a shared value at module scope on the server does not throw and does not keep the process alive. Call `electLeader` from client code only.
- **Put what the receiver needs in the message.** A message can arrive before the receiving tab can see what the sender just wrote to `localStorage` or a cookie; browsers sync those between tabs a moment later. Do not post "go and re-read storage".
- **Delivery is best-effort.** A message reaches the tabs that are open and listening when it is posted. For state a later tab must see, use `shareValue`.

## Browser support

Every browser with `BroadcastChannel` (Chrome 54, Firefox 38, Safari 15.4) natively, and older ones through the storage fallback. Leader election and locks need Web Locks (Chrome 69, Firefox 96, Safari 15.4); without it they degrade to running everywhere. The published code is ES2022.

## Developing

Requires Node.js 22.12 or newer and pnpm 12.

```sh
pnpm install
pnpm run check          # format, lint, build, types, tests with 100% coverage, package and size checks
pnpm run test:browser   # real tabs in Chromium, Firefox and WebKit (needs `pnpm exec playwright install`)
pnpm run test:next      # the Next.js example
pnpm run test:mutation  # every mutation of the source must be caught by a test
```

### Layout

| Path        | Contents                                                                  |
| ----------- | ------------------------------------------------------------------------- |
| `src/`      | The library. One file per entry point, plus the shared core.              |
| `test/`     | Unit, integration, type-level and property-based tests (Vitest).          |
| `e2e/`      | Real-browser tests (Playwright) and the small server that hosts them.     |
| `examples/` | One workspace package per framework and store. See [Examples](#examples). |
| `.github/`  | CI and release workflows.                                                 |

### How it is tested

| Kind                 | Tool           | What it establishes                                                               |
| -------------------- | -------------- | --------------------------------------------------------------------------------- |
| Unit and integration | Vitest         | Behaviour of every module, at 100% statement, branch, function and line coverage. |
| Type-level           | `expectTypeOf` | The public types accept and reject what they should.                              |
| Property-based       | fast-check     | Ordering, convergence and robustness hold for generated inputs.                   |
| Mutation             | Stryker        | Every change to the source is caught by a test; the threshold is 100%.            |
| Real browsers        | Playwright     | Actual tabs, in three engines, against the built package and every example.       |
| Package              | publint, attw  | The published files and types resolve correctly.                                  |
| Size                 | size-limit     | Each entry point stays within its budget, and tree-shaking keeps working.         |

### Releasing

Changes that affect users need a changeset: run `pnpm changeset` and commit the file it creates. On `main`, a workflow gathers pending changesets into a "Version Packages" pull request; merging that pull request publishes to npm and creates the GitHub release.

## License

[MIT](./LICENSE)

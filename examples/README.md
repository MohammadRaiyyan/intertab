# Examples

Each folder is a small, complete app showing `intertab` inside one stack. They are also the library's cross-framework test suite: Playwright opens each one in several real tabs and runs the same scenarios against all of them.

## Running them

From the repository root:

```sh
pnpm install
pnpm run examples:build   # builds the library, then every example
node e2e/server.mjs       # http://127.0.0.1:4173
```

Open `http://127.0.0.1:4173/examples/<name>/` in two tabs — for instance `/examples/react-19-zustand/` — and click around in one while watching the other.

The Next.js example has a server of its own:

```sh
pnpm --filter intertab-example-next-app run build
pnpm --filter intertab-example-next-app run start   # http://127.0.0.1:4174
```

## The counter examples

These are all the same app, so they can be compared line for line:

- a **counter** held in that ecosystem's store and kept equal in every tab with `shareValue`
- a **log** of plain messages from other tabs, received with `openChannel`

| Example            | What to look at                                                                   |
| ------------------ | --------------------------------------------------------------------------------- |
| `vanilla`          | The library with nothing around it.                                               |
| `react-18-redux`   | A Redux Toolkit store: `store.subscribe` out, a `replaced` action in.             |
| `react-19-zustand` | A Zustand store: `subscribe` out, `setState` in. Runs in StrictMode.              |
| `react-19-jotai`   | A Jotai atom, through the store's `sub`, `get` and `set`.                         |
| `react-19-ssr`     | `useSyncExternalStore` with a server snapshot; the module runs on the server too. |
| `vue-pinia`        | A Pinia store: `$subscribe` out, assignment in.                                   |
| `vue-ssr`          | Server rendering and hydration; the live value takes over in `onMounted`.         |
| `solid-1-store`    | A Solid 1 store, with `createEffect` and `onCleanup`.                             |
| `solid-2-store`    | The same in Solid 2's two-part effects and draft setters.                         |
| `angular-ngrx`     | An NgRx SignalStore in a zoneless Angular component.                              |

The binding is the same three lines everywhere: open the shared value from the store's current state, write incoming values into the store, and write the store's changes into the shared value. Setting a value it already has does nothing, which is what stops the two from echoing each other.

Scenarios run against every one of these, in `e2e/examples.spec.ts`:

- a change in one tab shows up in the other
- both tabs can change the value and stay equal
- a tab opened later starts from the current value
- a message reaches the other tab exactly once, and never its sender
- a tab that unmounts and mounts again catches up, and still listens only once
- for the server-rendered ones: the page arrives rendered and hydrates without a warning

## The session examples

Two examples reproduce what a real dashboard needs, each on a different router.

| Example             | What to look at                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `react-19-tanstack` | TanStack Router and Query. Signing in or out moves every other tab; switching company resets their data.  |
| `next-app`          | Next.js App Router. The session is a cookie the server checks; tabs follow each other through the router. |

Both use an `accept` guard, so a message of an unknown shape — say, from a tab still running an older build — is ignored rather than acted on. Their scenarios are in `e2e/dashboard.spec.ts` and `e2e/next.spec.ts`.

## Adding an example

1. Create `examples/<name>/package.json` with `"intertab": "workspace:*"` and the stack's own dependencies.
2. Write `examples/<name>/main.ts`. To join the shared scenarios it must render, inside `#root`:
   - `#count` showing the counter, and `#increment` to add one
   - `#send` to post `"hello"`, and one `#log li` per message received
   - `window.example = { mount, unmount }`
3. For a server-rendered example, also export `render()` from `server.ts`; the test server calls it and sends the result.
4. Add the name to `EXAMPLES` in `e2e/examples.spec.ts`.

Examples are bundled by `examples/build.mjs`, each against its own dependencies, which is how React 18 and 19, or Solid 1 and 2, coexist. An example with a build system of its own, like `next-app`, is skipped by that script and needs its own Playwright config.

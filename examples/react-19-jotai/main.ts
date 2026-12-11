// React 19 in StrictMode, with a Jotai atom kept equal in every tab.
import { type Channel, openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import { atom, createStore, Provider, useAtomValue, useSetAtom } from "jotai";
import {
  createElement as h,
  type ReactElement,
  StrictMode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";

const countAtom = atom(0);
const store = createStore();

/** Keeps the atom equal in every tab. Returns the function that stops. */
function syncCount(): () => void {
  const shared = shareValue("example:count", store.get(countAtom));
  const stopReceiving = shared.subscribe((count) => store.set(countAtom, count));
  const stopSending = store.sub(countAtom, () => shared.set(store.get(countAtom)));

  return () => {
    stopReceiving();
    stopSending();
    shared.close();
  };
}

function App(): ReactElement {
  const count = useAtomValue(countAtom);
  const setCount = useSetAtom(countAtom);
  const [log, setLog] = useState<string[]>([]);
  const messages = useRef<Channel<string>>(null);

  useEffect(syncCount, []);

  useEffect(() => {
    const channel = openChannel<string>("example:messages");
    channel.subscribe((text) => setLog((entries) => [...entries, text]));
    messages.current = channel;

    return () => channel.close();
  }, []);

  return h(
    "div",
    null,
    h("output", { id: "count" }, count),
    h("button", { id: "increment", onClick: () => setCount((value) => value + 1) }, "+1"),
    h("button", { id: "send", onClick: () => messages.current?.post("hello") }, "Send"),
    h(
      "ul",
      { id: "log" },
      log.map((text, index) => h("li", { key: index }, text)),
    ),
  );
}

let root: Root | undefined;

function mount(): void {
  root = createRoot(document.querySelector("#root") as HTMLElement);
  root.render(h(StrictMode, null, h(Provider, { store }, h(App))));
}

mount();

Object.assign(window, { example: { mount, unmount: () => root?.unmount() } });

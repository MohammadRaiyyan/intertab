// React 19 in StrictMode, with a Zustand store kept equal in every tab.
import { type Channel, openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import {
  createElement as h,
  type ReactElement,
  StrictMode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { create } from "zustand";

interface Counter {
  count: number;
  increment: () => void;
}

const useCounter = create<Counter>((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}));

/** Keeps the store's count equal in every tab. Returns the function that stops. */
function syncCounter(): () => void {
  const shared = shareValue("example:count", useCounter.getState().count);
  const stopReceiving = shared.subscribe((count) => useCounter.setState({ count }));
  const stopSending = useCounter.subscribe((state) => shared.set(state.count));

  return () => {
    stopReceiving();
    stopSending();
    shared.close();
  };
}

function App(): ReactElement {
  const count = useCounter((state) => state.count);
  const increment = useCounter((state) => state.increment);
  const [log, setLog] = useState<string[]>([]);
  const messages = useRef<Channel<string>>(null);

  useEffect(syncCounter, []);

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
    h("button", { id: "increment", onClick: increment }, "+1"),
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
  root.render(h(StrictMode, null, h(App)));
}

mount();

Object.assign(window, { example: { mount, unmount: () => root?.unmount() } });

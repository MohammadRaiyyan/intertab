// Rendered on the server, then hydrated: the same module runs in both places.
import { type Channel, openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import {
  createElement as h,
  type ReactElement,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

// Module scope on purpose: this line also runs on the server, where it must
// neither throw nor keep the process alive.
const count = shareValue("example:count", 0);

// The server has no other tabs to ask, so it always renders the initial value;
// hydration must start from the same one before switching to the live value.
const serverCount = (): number => 0;

export function App(): ReactElement {
  const value = useSyncExternalStore(count.subscribe, count.get, serverCount);
  const [log, setLog] = useState<string[]>([]);
  const messages = useRef<Channel<string>>(null);

  useEffect(() => {
    const channel = openChannel<string>("example:messages");
    channel.subscribe((text) => setLog((entries) => [...entries, text]));
    messages.current = channel;

    return () => channel.close();
  }, []);

  return h(
    "div",
    null,
    h("output", { id: "count" }, value),
    h("button", { id: "increment", onClick: () => count.set(count.get() + 1) }, "+1"),
    h("button", { id: "send", onClick: () => messages.current?.post("hello") }, "Send"),
    h(
      "ul",
      { id: "log" },
      log.map((text, index) => h("li", { key: index }, text)),
    ),
  );
}

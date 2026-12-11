// React 18 in StrictMode, with a Redux Toolkit store kept equal in every tab.
import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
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
import { Provider, useDispatch, useSelector } from "react-redux";

const counter = createSlice({
  name: "counter",
  initialState: { count: 0 },
  reducers: {
    incremented: (state) => {
      state.count += 1;
    },
    replaced: (state, action: PayloadAction<number>) => {
      state.count = action.payload;
    },
  },
});

const store = configureStore({ reducer: counter.reducer });

type State = ReturnType<typeof store.getState>;

/** Keeps the store's count equal in every tab. Returns the function that stops. */
function syncCounter(): () => void {
  const shared = shareValue("example:count", store.getState().count);
  const stopReceiving = shared.subscribe((count) =>
    store.dispatch(counter.actions.replaced(count)),
  );
  const stopSending = store.subscribe(() => shared.set(store.getState().count));

  return () => {
    stopReceiving();
    stopSending();
    shared.close();
  };
}

function App(): ReactElement {
  const count = useSelector((state: State) => state.count);
  const dispatch = useDispatch();
  const [log, setLog] = useState<string[]>([]);
  const messages = useRef<Channel<string> | null>(null);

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
    h("button", { id: "increment", onClick: () => dispatch(counter.actions.incremented()) }, "+1"),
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
  root.render(h(StrictMode, null, h(Provider, { store, children: h(App) })));
}

mount();

Object.assign(window, { example: { mount, unmount: () => root?.unmount() } });

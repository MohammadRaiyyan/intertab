// Solid 2 with a store kept equal in every tab.
import { render } from "@solidjs/web";
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import { createEffect, createStore, onSettled } from "solid-js";

function element<TTag extends keyof HTMLElementTagNameMap>(
  tag: TTag,
  properties: Partial<HTMLElementTagNameMap[TTag]>,
): HTMLElementTagNameMap[TTag] {
  return Object.assign(document.createElement(tag), properties);
}

function Example(): HTMLElement[] {
  const [state, setState] = createStore({ count: 0, log: [] as string[] });

  const shared = shareValue("example:count", 0);
  shared.subscribe((count) =>
    setState((draft) => {
      draft.count = count;
    }),
  );
  createEffect(
    () => state.count,
    (count) => shared.set(count),
  );

  const messages = openChannel<string>("example:messages");
  messages.subscribe((text) =>
    setState((draft) => {
      draft.log.push(text);
    }),
  );

  onSettled(() => () => {
    shared.close();
    messages.close();
  });

  const output = element("output", { id: "count" });
  createEffect(
    () => state.count,
    (count) => {
      output.textContent = String(count);
    },
  );

  const list = element("ul", { id: "log" });
  createEffect(
    () => [...state.log],
    (log) => {
      list.replaceChildren(...log.map((text) => element("li", { textContent: text })));
    },
  );

  return [
    output,
    element("button", {
      id: "increment",
      textContent: "+1",
      onclick: () =>
        setState((draft) => {
          draft.count += 1;
        }),
    }),
    element("button", { id: "send", textContent: "Send", onclick: () => messages.post("hello") }),
    list,
  ];
}

let dispose: (() => void) | undefined;

function mount(): void {
  dispose = render(Example, document.querySelector("#root") as HTMLElement);
}

mount();

Object.assign(window, { example: { mount, unmount: () => dispose?.() } });

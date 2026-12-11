// Solid 1 with a store kept equal in every tab.
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import { createEffect, onCleanup } from "solid-js";
import { createStore } from "solid-js/store";
import { render } from "solid-js/web";

function element<TTag extends keyof HTMLElementTagNameMap>(
  tag: TTag,
  properties: Partial<HTMLElementTagNameMap[TTag]>,
): HTMLElementTagNameMap[TTag] {
  return Object.assign(document.createElement(tag), properties);
}

function Example(): HTMLElement[] {
  const [state, setState] = createStore({ count: 0, log: [] as string[] });

  const shared = shareValue("example:count", state.count);
  shared.subscribe((count) => setState("count", count));
  createEffect(() => shared.set(state.count));

  const messages = openChannel<string>("example:messages");
  messages.subscribe((text) => setState("log", (log) => [...log, text]));

  onCleanup(() => {
    shared.close();
    messages.close();
  });

  const output = element("output", { id: "count" });
  createEffect(() => {
    output.textContent = String(state.count);
  });

  const list = element("ul", { id: "log" });
  createEffect(() => {
    list.replaceChildren(...state.log.map((text) => element("li", { textContent: text })));
  });

  return [
    output,
    element("button", {
      id: "increment",
      textContent: "+1",
      onclick: () => setState("count", (count) => count + 1),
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

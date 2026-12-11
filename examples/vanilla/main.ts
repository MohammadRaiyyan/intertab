// No framework and no store: the library on its own.
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";

const root = document.querySelector("#root") as HTMLElement;

function mount(): () => void {
  root.innerHTML = `
    <output id="count">0</output>
    <button id="increment">+1</button>
    <button id="send">Send</button>
    <ul id="log"></ul>
  `;
  const output = root.querySelector("#count") as HTMLOutputElement;
  const log = root.querySelector("#log") as HTMLUListElement;

  const count = shareValue("example:count", 0);
  count.subscribe((value) => {
    output.textContent = String(value);
  });
  root.querySelector("#increment")?.addEventListener("click", () => count.set(count.get() + 1));

  const messages = openChannel<string>("example:messages");
  messages.subscribe((text) => {
    log.append(Object.assign(document.createElement("li"), { textContent: text }));
  });
  root.querySelector("#send")?.addEventListener("click", () => messages.post("hello"));

  return () => {
    count.close();
    messages.close();
    root.replaceChildren();
  };
}

let unmount = mount();

Object.assign(window, {
  example: {
    mount: () => {
      unmount = mount();
    },
    unmount: () => unmount(),
  },
});

// Vue 3 with a Pinia store kept equal in every tab.
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import { createPinia, defineStore } from "pinia";
import { type App, createApp, defineComponent, h, onUnmounted, ref } from "vue";

const useCounter = defineStore("counter", {
  state: () => ({ count: 0 }),
  actions: {
    increment() {
      this.count += 1;
    },
  },
});

const Example = defineComponent({
  setup() {
    const counter = useCounter();
    const log = ref<string[]>([]);

    const shared = shareValue("example:count", counter.count);
    shared.subscribe((count) => {
      counter.count = count;
    });
    counter.$subscribe((_mutation, state) => shared.set(state.count), { flush: "sync" });

    const messages = openChannel<string>("example:messages");
    messages.subscribe((text) => {
      log.value = [...log.value, text];
    });

    onUnmounted(() => {
      shared.close();
      messages.close();
    });

    return () =>
      h("div", [
        h("output", { id: "count" }, String(counter.count)),
        h("button", { id: "increment", onClick: () => counter.increment() }, "+1"),
        h("button", { id: "send", onClick: () => messages.post("hello") }, "Send"),
        h(
          "ul",
          { id: "log" },
          log.value.map((text) => h("li", text)),
        ),
      ]);
  },
});

let app: App | undefined;

function mount(): void {
  app = createApp(Example);
  app.use(createPinia());
  app.mount("#root");
}

mount();

Object.assign(window, { example: { mount, unmount: () => app?.unmount() } });

// Rendered on the server, then hydrated: the same module runs in both places.
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";
import { defineComponent, h, onMounted, onUnmounted, ref } from "vue";

// Module scope on purpose: this line also runs on the server, where it must
// neither throw nor keep the process alive.
const count = shareValue("example:count", 0);

export const Example = defineComponent({
  setup() {
    // Starts from what the server rendered; the live value takes over once
    // mounted, so hydration never sees a mismatch.
    const value = ref(0);
    const log = ref<string[]>([]);
    const messages = openChannel<string>("example:messages");
    let stopFollowing: (() => void) | undefined;

    onMounted(() => {
      value.value = count.get();
      stopFollowing = count.subscribe((next) => {
        value.value = next;
      });
      messages.subscribe((text) => {
        log.value = [...log.value, text];
      });
    });

    onUnmounted(() => {
      stopFollowing?.();
      messages.close();
    });

    return () =>
      h("div", [
        h("output", { id: "count" }, String(value.value)),
        h("button", { id: "increment", onClick: () => count.set(count.get() + 1) }, "+1"),
        h("button", { id: "send", onClick: () => messages.post("hello") }, "Send"),
        h(
          "ul",
          { id: "log" },
          log.value.map((text) => h("li", text)),
        ),
      ]);
  },
});

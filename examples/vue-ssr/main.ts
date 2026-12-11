import { type App, createApp, createSSRApp } from "vue";

import { Example } from "./app.ts";

let app: App = createSSRApp(Example);
app.mount("#root");

Object.assign(window, {
  example: {
    mount: () => {
      app = createApp(Example);
      app.mount("#root");
    },
    unmount: () => app.unmount(),
  },
});

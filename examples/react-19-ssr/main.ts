import { createElement as h, StrictMode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";

import { App } from "./app.ts";

const container = document.querySelector("#root") as HTMLElement;
const tree = h(StrictMode, null, h(App));

let root: Root = hydrateRoot(container, tree);

Object.assign(window, {
  example: {
    mount: () => {
      root = createRoot(container);
      root.render(tree);
    },
    unmount: () => root.unmount(),
  },
});

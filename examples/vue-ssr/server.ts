import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";

import { Example } from "./app.ts";

export function render(): Promise<string> {
  return renderToString(createSSRApp(Example));
}

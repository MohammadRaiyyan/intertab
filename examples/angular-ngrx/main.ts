// Angular (zoneless) with an NgRx SignalStore kept equal in every tab.
// Compiled in the browser, so the example needs no Angular build step.
// oxlint-disable-next-line import/no-unassigned-import -- the compiler registers itself when loaded
import "@angular/compiler";

import {
  type ApplicationRef,
  Component,
  DestroyRef,
  effect,
  inject,
  provideZonelessChangeDetection,
  signal,
} from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { patchState, signalStore, withMethods, withState } from "@ngrx/signals";
import { openChannel } from "intertab";
import { shareValue } from "intertab/shared";

const CounterStore = signalStore(
  withState({ count: 0 }),
  withMethods((store) => ({
    increment: () => patchState(store, (state) => ({ count: state.count + 1 })),
    replace: (count: number) => patchState(store, { count }),
  })),
);

class ExampleComponent {
  readonly counter = inject(CounterStore);
  readonly log = signal<string[]>([]);
  readonly messages = openChannel<string>("example:messages");

  constructor() {
    const shared = shareValue("example:count", this.counter.count());
    shared.subscribe((count) => this.counter.replace(count));
    effect(() => shared.set(this.counter.count()));

    this.messages.subscribe((text) => this.log.update((log) => [...log, text]));

    inject(DestroyRef).onDestroy(() => {
      shared.close();
      this.messages.close();
    });
  }
}

const Example = Component({
  selector: "example-app",
  providers: [CounterStore],
  template: `
    <output id="count">{{ counter.count() }}</output>
    <button id="increment" (click)="counter.increment()">+1</button>
    <button id="send" (click)="messages.post('hello')">Send</button>
    <ul id="log">
      @for (text of log(); track $index) {
        <li>{{ text }}</li>
      }
    </ul>
  `,
})(ExampleComponent);

let application: ApplicationRef | undefined;

async function mount(): Promise<void> {
  document.querySelector("#root")?.append(document.createElement("example-app"));
  application = await bootstrapApplication(Example, {
    providers: [provideZonelessChangeDetection()],
  });
}

void mount();

Object.assign(window, { example: { mount, unmount: () => application?.destroy() } });

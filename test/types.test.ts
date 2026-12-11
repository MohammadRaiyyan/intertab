import { describe, expectTypeOf, it } from "vitest";

import {
  autoTransport,
  broadcastChannelTransport,
  type Channel,
  type Connection,
  type Listener,
  type MessageMeta,
  openChannel,
  silentTransport,
  storageTransport,
  type Transport,
  tabId,
} from "../src/index.ts";

type SessionChange = { kind: "signed-in"; userId: string } | { kind: "signed-out" };

// These assertions are checked by `tsc`; running them only proves they load.
describe("public types", () => {
  it("types a channel by its message", () => {
    const channel = openChannel<SessionChange>("session", { transport: silentTransport });

    expectTypeOf(channel).toEqualTypeOf<Channel<SessionChange>>();
    expectTypeOf(channel.post).parameters.toEqualTypeOf<[message: SessionChange]>();
    expectTypeOf(channel.close).toEqualTypeOf<() => void>();

    // @ts-expect-error -- "expired" is not a kind of SessionChange
    channel.post({ kind: "expired" });
    // @ts-expect-error -- signing in requires the user id
    channel.post({ kind: "signed-in" });
  });

  it("hands the listener the message and its sender", () => {
    const channel = openChannel<SessionChange>("session", { transport: silentTransport });

    expectTypeOf(channel.subscribe).parameter(0).toEqualTypeOf<Listener<SessionChange>>();
    expectTypeOf(channel.subscribe).returns.toEqualTypeOf<() => void>();
    expectTypeOf<Listener<SessionChange>>().parameters.toEqualTypeOf<
      [message: SessionChange, meta: MessageMeta]
    >();
    expectTypeOf<MessageMeta>().toEqualTypeOf<{ readonly from: string }>();
  });

  it("makes the options, and the transport within them, optional", () => {
    expectTypeOf(openChannel<string>).toBeCallableWith("session");
    expectTypeOf(openChannel<string>).toBeCallableWith("session", {});
  });

  it("exposes every built-in transport as a Transport", () => {
    expectTypeOf(autoTransport).toEqualTypeOf<Transport>();
    expectTypeOf(broadcastChannelTransport).toEqualTypeOf<Transport>();
    expectTypeOf(storageTransport).toEqualTypeOf<Transport>();
    expectTypeOf(silentTransport).toEqualTypeOf<Transport>();
  });

  it("lets a custom transport treat packets as opaque", () => {
    expectTypeOf<Transport>().parameters.toEqualTypeOf<
      [name: string, receive: (packet: unknown) => void]
    >();
    expectTypeOf<Transport>().returns.toEqualTypeOf<Connection>();
    expectTypeOf<Connection["send"]>().parameter(0).toBeUnknown();
  });

  it("identifies the tab with a string", () => {
    expectTypeOf(tabId).toBeString();
  });
});

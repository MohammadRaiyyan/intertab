"use client";

import { openChannel } from "intertab";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type SessionChange = { kind: "signed-in" } | { kind: "signed-out" };

const CHANNEL = "example:session";
const LOGIN = "/login";
const HOME = "/";

function isSessionChange(message: unknown): boolean {
  const kind = (message as { kind?: unknown } | null)?.kind;

  return kind === "signed-in" || kind === "signed-out";
}

function announce(change: SessionChange): void {
  const channel = openChannel<SessionChange>(CHANNEL);
  channel.post(change);
  channel.close();
}

/** Moves this tab along when another tab signs in or out. */
export function SessionSync() {
  const router = useRouter();
  const pathname = usePathname();
  const onLoginPage = useRef(pathname === LOGIN);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    onLoginPage.current = pathname === LOGIN;
  }, [pathname]);

  useEffect(() => {
    const channel = openChannel<SessionChange>(CHANNEL, { accept: isSessionChange });
    channel.subscribe((change) => {
      if (change.kind === "signed-in" && onLoginPage.current) {
        setNotice("Signed in from another tab");
        router.replace(HOME);
      }
      if (change.kind === "signed-out" && !onLoginPage.current) {
        setNotice("Signed out from another tab");
        router.replace(LOGIN);
      }
    });

    return () => channel.close();
  }, [router]);

  return <p id="notice">{notice}</p>;
}

export function SignIn() {
  const router = useRouter();

  const signIn = (): void => {
    document.cookie = "session=token; path=/";
    announce({ kind: "signed-in" });
    router.replace(HOME);
  };

  return (
    <button id="sign-in" onClick={signIn}>
      Sign in
    </button>
  );
}

export function SignOut() {
  const router = useRouter();

  const signOut = (): void => {
    document.cookie = "session=; path=/; max-age=0";
    announce({ kind: "signed-out" });
    router.replace(LOGIN);
  };

  return (
    <button id="sign-out" onClick={signOut}>
      Sign out
    </button>
  );
}

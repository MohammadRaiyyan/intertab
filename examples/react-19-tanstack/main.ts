// The two cross-tab flows of a real dashboard, on TanStack Router and Query:
//   - signing in or out in one tab moves every other tab along with it
//   - switching company in one tab resets tenant data in every other tab
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider,
  useRouter,
} from "@tanstack/react-router";
import { openChannel } from "intertab";
import { createElement as h, type ReactElement, StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

type SessionChange = { kind: "signed-in" } | { kind: "signed-out" };
type CompanyChange = { companyName: string };

// Stand-ins for what a server holds: every tab of the browser sees the same.
const TOKEN = "example:token";
const COMPANY = "example:company";
// Survives the reload that adopting another tab's session causes.
const NOTICE = "example:notice";

// What this tab believes, as opposed to what the browser now holds.
const signedInHere = localStorage.getItem(TOKEN) !== null;

const readCompany = (): string => localStorage.getItem(COMPANY) ?? "Acme";

function isSessionChange(message: unknown): boolean {
  const kind = (message as { kind?: unknown } | null)?.kind;

  return kind === "signed-in" || kind === "signed-out";
}

function isCompanyChange(message: unknown): boolean {
  return typeof (message as { companyName?: unknown } | null)?.companyName === "string";
}

function announce<TMessage>(name: string, message: TMessage): void {
  const channel = openChannel<TMessage>(name);
  channel.post(message);
  channel.close();
}

/** Leaves a notice for the next page load, then reloads into `path`. */
function adopt(path: string, notice: string): void {
  sessionStorage.setItem(NOTICE, notice);
  window.location.hash = path;
  window.location.reload();
}

function useAdoptSessionChange(): void {
  useEffect(() => {
    const channel = openChannel<SessionChange>("example:session", { accept: isSessionChange });
    channel.subscribe((change) => {
      if (change.kind === "signed-in" && !signedInHere) adopt("/", "Signed in from another tab");
      if (change.kind === "signed-out" && signedInHere)
        adopt("/login", "Signed out from another tab");
    });

    return () => channel.close();
  }, []);
}

function useAdoptCompanyChange(showNotice: (notice: string) => void): void {
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    const channel = openChannel<CompanyChange>("example:company", { accept: isCompanyChange });
    channel.subscribe((change) => {
      // The message can arrive before the browser shows this tab the other
      // tab's write to storage, so act on what the message says.
      localStorage.setItem(COMPANY, change.companyName);

      void router
        .navigate({ to: "/" })
        .then(() => Promise.all([queryClient.resetQueries(), router.invalidate()]));
      showNotice(`Switched to ${change.companyName}`);
    });

    return () => channel.close();
  }, [queryClient, router, showNotice]);
}

function Root(): ReactElement {
  const [notice, setNotice] = useState(() => {
    const left = sessionStorage.getItem(NOTICE) ?? "";
    sessionStorage.removeItem(NOTICE);

    return left;
  });

  useAdoptSessionChange();
  useAdoptCompanyChange(setNotice);

  return h("div", null, h("p", { id: "notice" }, notice), h(Outlet));
}

function signIn(): void {
  localStorage.setItem(TOKEN, "token");
  announce<SessionChange>("example:session", { kind: "signed-in" });
  window.location.hash = "/";
  window.location.reload();
}

function signOut(): void {
  localStorage.removeItem(TOKEN);
  announce<SessionChange>("example:session", { kind: "signed-out" });
  window.location.hash = "/login";
  window.location.reload();
}

function Login(): ReactElement {
  return h(
    "main",
    null,
    h("h1", { id: "page" }, "login"),
    h("button", { id: "sign-in", onClick: signIn }, "Sign in"),
  );
}

function Home(): ReactElement {
  const queryClient = useQueryClient();
  const company = useQuery({
    queryKey: ["company"],
    queryFn: () => Promise.resolve(readCompany()),
  });

  const switchTo = (companyName: string) => (): void => {
    localStorage.setItem(COMPANY, companyName);
    announce<CompanyChange>("example:company", { companyName });
    void queryClient.resetQueries();
  };

  return h(
    "main",
    null,
    h("h1", { id: "page" }, "home"),
    h("output", { id: "company" }, company.data ?? ""),
    h("button", { id: "switch-acme", onClick: switchTo("Acme") }, "Acme"),
    h("button", { id: "switch-globex", onClick: switchTo("Globex") }, "Globex"),
    h("button", { id: "sign-out", onClick: signOut }, "Sign out"),
  );
}

const rootRoute = createRootRoute({ component: Root });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    if (!signedInHere) throw redirect({ to: "/login" });
  },
  component: Home,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: () => {
    if (signedInHere) throw redirect({ to: "/" });
  },
  component: Login,
});

const router = createRouter({
  routeTree: rootRoute.addChildren([homeRoute, loginRoute]),
  history: createHashHistory(),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const queryClient = new QueryClient();

createRoot(document.querySelector("#root") as HTMLElement).render(
  h(
    StrictMode,
    null,
    h(QueryClientProvider, { client: queryClient }, h(RouterProvider, { router })),
  ),
);

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SignOut } from "./session";

// Rendered on the server for every request: the session is read from the cookie.
export default async function Home() {
  const session = await cookies();
  if (!session.has("session")) redirect("/login");

  return (
    <main>
      <h1 id="page">home</h1>
      <SignOut />
    </main>
  );
}

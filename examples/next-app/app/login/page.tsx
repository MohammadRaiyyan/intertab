import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SignIn } from "../session";

export default async function Login() {
  const session = await cookies();
  if (session.has("session")) redirect("/");

  return (
    <main>
      <h1 id="page">login</h1>
      <SignIn />
    </main>
  );
}

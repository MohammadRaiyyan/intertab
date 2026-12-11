import type { ReactNode } from "react";

import { SessionSync } from "./session";

export const metadata = { title: "intertab with Next.js" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionSync />
        {children}
      </body>
    </html>
  );
}

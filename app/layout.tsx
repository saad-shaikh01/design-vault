import type { ReactNode } from "react";
export const metadata = {
  title: "DesignVault",
  robots: { index: false, follow: false },
};
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}

import type { ReactNode } from "react";
import { Shell } from "./shell";
import "./studio.css";
import "./controls.css";
import "./shell.css";
import "./messaging.css";
import "./sequences/sequences.css";

export const metadata = { title: "Client Studio" };
export default function Layout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}

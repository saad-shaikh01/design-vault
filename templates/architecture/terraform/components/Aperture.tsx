"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { track } from "../animations/timeline";
import s from "../styles/terraform.module.css";

// Writes scroll progress to --p; CSS turns it into a doorway, arch or slot reveal.
export default function Aperture({ shape, children, className = "" }: { shape: "door" | "slot" | "arch"; children: ReactNode; className?: string }) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => track(node.current!, (t) => node.current!.style.setProperty("--p", String(Math.min(1, t * 2.1))), "pass"), []);
  return (
    <div ref={node} className={`${s.aperture} ${s[shape]} ${className}`} data-motion={"aperture-" + shape}>
      {children}
    </div>
  );
}

export default function Print({ variant }: { variant: number }) {
  const inks = [
    "var(--colors-orange)",
    "var(--colors-blue)",
    "var(--colors-ink)",
  ];
  return (
    <svg
      id={variant === 1 ? "component-print" : undefined}
      data-component="print"
      aria-hidden="true"
      viewBox="0 0 1000 500"
      preserveAspectRatio="xMidYMid slice"
      style={{ background: inks[variant] }}
    >
      {Array.from({ length: 52 }, (_, i) => (
        <ellipse
          key={i}
          cx={500}
          cy={250}
          rx={480 - i * 4}
          ry={115 + i * 1.6}
          stroke={variant ? "var(--colors-paper)" : "var(--colors-ink)"}
          strokeWidth={3}
          fill="none"
          transform={"rotate(" + (i * (variant + 1) * 1.75 - 44) + " 500 250)"}
        />
      ))}
    </svg>
  );
}

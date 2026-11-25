const CARAMEL_GRADIENT = "linear-gradient(90deg, #c8661b 0%, #e0912f 45%, #e1251b 100%)";

export function BrandMark({ showFormerName = true }: { showFormerName?: boolean }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 8 }}>
      <span aria-hidden="true">🍬</span>
      <span
        style={{
          backgroundImage: CARAMEL_GRADIENT,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          fontWeight: 800,
          letterSpacing: "0.01em",
        }}
      >
        Caramelo
      </span>
      {showFormerName && (
        <span style={{ fontSize: "0.55em", fontWeight: 400, opacity: 0.6, whiteSpace: "nowrap" }}>
          formerly PIM
        </span>
      )}
    </span>
  );
}

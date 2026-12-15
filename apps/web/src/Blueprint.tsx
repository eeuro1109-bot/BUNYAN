// Axonometric construction drawing. Project each bay onto the same two axes.
const point = (x: number, y: number, z: number) =>
  [280 + x - y, 224 - (x + y) * 0.365 - z].join(",");
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
function volume(
  x: number,
  y: number,
  w: number,
  d: number,
  base: number,
  levels: number,
) {
  const p = (a: number, b: number, h: number) => point(x + a, y + b, base + h);
  const H = levels * 24;
  return (
    <g>
      {[false, true].map((side) => {
        const len = side ? d : w;
        const q = (v: number, h: number) => (side ? p(0, v, h) : p(v, 0, h));
        return (
          <g key={String(side)}>
            <polygon
              fill={side ? "var(--glass)" : "var(--ink)"}
              points={[q(0, 0), q(len, 0), q(len, H), q(0, H)].join(" ")}
            />
            {range(len / 8).map((i) => (
              <path
                key={i}
                opacity={i % 4 === 0 ? 1 : 0.45}
                d={"M" + q(i * 8, 0) + "L" + q(i * 8, H)}
              />
            ))}
            {range(levels).map((i) => (
              <polygon
                key={i}
                fill="var(--beam)"
                points={[
                  q(0, i * 24 + 20),
                  q(len, i * 24 + 20),
                  q(len, i * 24 + 24),
                  q(0, i * 24 + 24),
                ].join(" ")}
              />
            ))}
          </g>
        );
      })}
      <polygon
        fill="var(--roof)"
        points={[p(0, 0, H), p(w, 0, H), p(w, d, H), p(0, d, H)].join(" ")}
      />
      {[0, 6].map((offset) => (
        <path
          key={offset}
          d={
            "M" +
            p(offset, offset, H) +
            "L" +
            p(w - offset, offset, H) +
            "L" +
            p(w - offset, d - offset, H) +
            "L" +
            p(offset, d - offset, H) +
            "Z"
          }
        />
      ))}
    </g>
  );
}
export function Blueprint() {
  return (
    <svg
      aria-hidden="true"
      className="drawing"
      viewBox="0 -45 580 310"
      fill="none"
      stroke="currentColor"
      strokeWidth=".85"
    >
      <g opacity=".36">
        {range(19).map((i) => (
          <path
            key={i}
            d={`M${40 + i * 28} 0v260 M0 ${i * 17}h580`}
            strokeWidth=".5"
          />
        ))}
      </g>
      {range(9).map((i) => (
        <path
          key={i}
          opacity=".52"
          strokeDasharray={i % 3 ? "5 4" : "none"}
          d={`M0 ${85 + i * 28}l580 -212 M0 ${i * 27 - 114}l580 212`}
        />
      ))}
      {[56, 120, 184, 248, 280, 344, 408, 472].map((x) => (
        <path
          key={x}
          d={"M" + x + " 0v260"}
          strokeDasharray="9 4 2 4"
          opacity=".75"
        />
      ))}
      {volume(-20, -20, 224, 224, 0, 1)}
      {volume(0, 0, 192, 192, 24, 2)}
      {volume(48, 16, 128, 128, 72, 3)}
      {volume(80, 48, 64, 64, 144, 1)}
      <path d="M56 124V50h180M50 124h12m-12 0 12-6M46 50h20M50 54l12-8M472 154h44V80h-60M511 85l10-10M511 159l10-10M280 233v21m-7-6 14-10M70 166l210 77 210-77" />
      <g
        direction="ltr"
        fontFamily="monospace"
        fontSize="10"
        stroke="none"
        fill="currentColor"
      >
        <text x="74" y="43">
          + 18.600
        </text>
        <text x="525" y="121">
          7.200
        </text>
        <text x="90" y="195" transform="rotate(20 90 195)">
          24 000
        </text>
      </g>
    </svg>
  );
}

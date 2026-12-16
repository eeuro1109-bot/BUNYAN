export default function Metric({
  label,
  value,
  unit,
}: {
  label: string;
  value?:
    | { toSignificantDigits(n: number): { toString(): string } }
    | null
    | undefined;
  unit: string;
}) {
  return (
    <div className="ccMetric">
      <span>{label}</span>
      <strong>
        <bdi>{value?.toSignificantDigits(8).toString() ?? "—"}</bdi>{" "}
        <small>{unit}</small>
      </strong>
    </div>
  );
}

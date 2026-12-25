import { C } from "@/components/brand/cleanTokens";

export default function InsightStatCard({ label, value, subtext }) {
  return (
    <div className="min-w-0 rounded-2xl p-3" style={{ background: C.surface, border: "1px solid " + C.hair }}>
      <p className="text-sm" style={{ color: C.slate }}>{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: C.ink }}>{value}</p>
      <p className="mt-1 text-sm" style={{ color: C.slate }}>{subtext}</p>
    </div>
  );
}

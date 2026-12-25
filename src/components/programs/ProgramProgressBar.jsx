import { C } from "../brand/cleanTokens";

export default function ProgramProgressBar({ value = 0, className = "", label = "Programme progress" }) {
  const safe = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(safe)}
      className={`h-2 overflow-hidden rounded-full ${className}`.trim()}
      style={{ backgroundColor: C.hair }}>
      <div
        className="h-full rounded-full motion-safe:transition-[width] duration-300"
        style={{ width: `${safe}%`, backgroundColor: C.crimson }}
      />
    </div>
  );
}

import { useLayoutEffect, useRef } from "react";

export default function StageTools({ sections, active, onSelect }) {
  const selected = useRef(null);
  useLayoutEffect(() => {
    const button = selected.current;
    if (button) button.parentElement.scrollLeft = Math.max(0, button.offsetLeft - button.parentElement.offsetLeft - 10);
  }, [active]);
  return <nav className="fw-stage-tools" aria-label="Care tools">
    {sections.map(({ id, label }) => (
      <button key={id} type="button" aria-pressed={active === id} ref={active === id ? selected : null}
        onClick={() => onSelect(id)}>{label}</button>
    ))}
  </nav>;
}

import { useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import useSecondaryJess from "@/components/jess/useSecondaryJess";

export default function AssistantOrb() {
  const { user } = useAuth();
  return user?.id ? <Orb key={user.id} ownerId={user.id} /> : null;
}

function Orb({ ownerId }) {
  const { guard } = useSecondaryJess(ownerId);
  const positionKey = "fw_orb_pos:" + ownerId;
  const defaultPos = () => ({ x: window.innerWidth - 84, y: 100 });
  const [position, setPosition] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(positionKey));
      if (Number.isFinite(stored?.x) && Number.isFinite(stored?.y)) {
        return {
          x: Math.min(window.innerWidth - 64, Math.max(8, stored.x)),
          y: Math.min(window.innerHeight - 80, Math.max(8, stored.y)),
        };
      }
    } catch { /* A device without storage can still open the assistant. */ }
    return defaultPos();
  });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef({ offsetX: 0, offsetY: 0, moved: false });
  const tap = async () => {
    if (dragRef.current.moved) return;
    try {
      await guard();
      window.dispatchEvent(new CustomEvent("fw_open_assistant", { detail: { ownerId } }));
    } catch { /* An unverified account cannot open the assistant. */ }
  };

  const startDrag = (clientX, clientY) => {
    dragRef.current = { offsetX: clientX - position.x, offsetY: clientY - position.y, moved: false };
    setDragging(true);
  };
  const moveDrag = (clientX, clientY) => {
    if (!dragging) return;
    dragRef.current.moved = true;
    setPosition({
      x: Math.min(window.innerWidth - 64, Math.max(8, clientX - dragRef.current.offsetX)),
      y: Math.min(window.innerHeight - 80, Math.max(8, clientY - dragRef.current.offsetY)),
    });
  };
  const endDrag = () => {
    if (!dragging) return;
    setDragging(false);
    try { localStorage.setItem(positionKey, JSON.stringify(position)); } catch { /* Keep the current position. */ }
    if (!dragRef.current.moved) tap();
  };

  return (
    <>
      <style>{`@keyframes orb-pulse{0%,100%{transform:scale(1);opacity:.5}50%{transform:scale(1.4);opacity:.1}}`}</style>

      <button
        type="button" aria-label="Open Jess"
        onClick={event => { if (event.detail === 0) { dragRef.current.moved = false; tap(); } }}
        onMouseDown={(e) => startDrag(e.clientX, e.clientY)}
        onMouseMove={(e) => { if (dragging) moveDrag(e.clientX, e.clientY); }}
        onMouseUp={endDrag}
        onTouchStart={(e) => startDrag(e.touches[0].clientX, e.touches[0].clientY)}
        onTouchMove={(e) => { if (dragging) { e.preventDefault(); moveDrag(e.touches[0].clientX, e.touches[0].clientY); } }}
        onTouchEnd={endDrag}
        style={{
          position: "fixed", zIndex: 79, left: position.x, top: position.y,
          width: 54, height: 54, borderRadius: 9999,
          border: "1px solid var(--rose-dust-light)",
          backgroundColor: "var(--surface)",
          boxShadow: dragging ? "var(--shadow-lg)" : "var(--shadow-md)",
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: dragging ? "grabbing" : "pointer",
          touchAction: "none",
        }}
      >
        <div style={{ position: "absolute", inset: 8, borderRadius: "50%", backgroundColor: "var(--rose-dust)", animation: "orb-pulse 2.4s ease-in-out infinite", pointerEvents: "none" }} />
        <div style={{ position: "relative", width: 28, height: 28, borderRadius: "50%", background: "radial-gradient(circle at 38% 32%, rgba(232,196,208,0.95) 0%, var(--rose-dust) 58%, #8A3858 100%)", boxShadow: "0 0 12px rgba(196,132,154,0.45)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Sparkles className="w-3.5 h-3.5" style={{ color: "white" }} />
        </div>
      </button>


    </>
  );
}
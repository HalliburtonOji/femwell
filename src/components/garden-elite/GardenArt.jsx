import { useEffect, useRef, useState } from "react";

// Once requested, keep the content mounted so scrolling preserves open tools and drafts.
export function useGardenReveal(requested = false) {
  const ref = useRef(null);
  const [ready, setReady] = useState(requested || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (ready || !ref.current) return;
    if (requested) {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setReady(true);
      observer.disconnect();
    }, { rootMargin: "220px 80px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ready, requested]);
  return [ref, ready || requested];
}

// Leave each drawing’s space in the layout. Its caption, button and card
// are available even before the browser has drawn the botanical detail.
export default function GardenArt({ width, height = width, children }) {
  const [ref, ready] = useGardenReveal();
  return <span ref={ref} aria-hidden="true" style={{ display: "block", width, height, flexShrink: 0, lineHeight: 0 }}>
    {ready && children}
  </span>;
}

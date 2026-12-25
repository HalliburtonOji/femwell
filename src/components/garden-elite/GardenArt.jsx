import { useEffect, useRef, useState } from "react";

// Leave each drawing’s space in the layout. Its caption, button and card
// are available even before the browser has drawn the botanical detail.
export default function GardenArt({ width, height = width, children }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (ready || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setReady(true);
      observer.disconnect();
    }, { rootMargin: "220px 80px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ready]);

  return <span ref={ref} aria-hidden="true" style={{ display: "block", width, height, flexShrink: 0, lineHeight: 0 }}>
    {ready && children}
  </span>;
}

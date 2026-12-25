// /Lifestyle and /LifestyleElite share Halli's approved selected design.
// Revert this page's props to <LifestyleEliteShell /> to restore the prior presentation.
import LifestyleEliteShell from "@/components/lifestyle-elite/LifestyleEliteShell";
import "@/components/lifestyle-elite/SkyWorlds.css";
import "@/components/lifestyle-elite/FocusedLifestyle.css";
import "@/components/lifestyle-elite/CalmLifestyle.css";

export default function LifestyleElite({ routeActive = true, accountId }) {
  return <main className="fw-sky-worlds fw-lifestyle-main fw-calm-lifestyle" data-world="petal-press">
    <LifestyleEliteShell routeActive={routeActive} accountId={accountId} enableFocus layout="bespoke" clean previewActions initialSection="read" continuousSky celestialSky firstFoldVariant="living" dailySkyLessons artDirection="sky-worlds" skyWorld="petal-press" contentRoute="/Lifestyle" focusedPreview calmLayout />
  </main>;
}

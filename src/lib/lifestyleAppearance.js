// Presentation-only route handoff. Keep the exact source ID, edition and fragment.
export function calmLifestyleDestination(href, { returnToMain = false, savedTab = null, originSection = null } = {}) {
  if (!href || href === "#") return href;
  try {
    const url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin) return href;
    if (["/LifestyleDetail", "/FictionReader"].includes(url.pathname)) {
      url.searchParams.set("appearance", "calm");
      if (returnToMain) url.searchParams.set("from", "lifestyle-main");
      if (returnToMain && originSection === "yours") url.searchParams.set("return_section", "yours");
    }
    if (returnToMain && ["/BookReader", "/ReaderMarginDemo"].includes(url.pathname)) {
      url.pathname = "/BookReader";
      url.searchParams.set("appearance", "calm");
      url.searchParams.set("from", "lifestyle-main");
      if (["ADVICE", "LIFESTYLE", "CONTENT", "PROGRAM", "JOURNAL", "EVENT"].includes(savedTab)) {
        url.searchParams.set("via", "saved");
        url.searchParams.set("saved_tab", savedTab);
      } else if (originSection === "yours") url.searchParams.set("return_section", "yours");
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return href; }
}

// Only a link that actually pushed a reader can mark the previous entry.
// Direct links use their validated destination even with unrelated history.
export function returnToLifestyleSource(navigate, state, destination) {
  const source = destination.split("?")[0];
  const steps = state?.lifestyleSteps ?? 1;
  if (state?.lifestyleSource === source && Number.isSafeInteger(steps) && steps > 0) {
    navigate(-steps);
  } else {
    navigate(destination, { replace: true });
  }
}

// Preserve an allowlisted directory state across a detail visit. The item
// can be named, but the query cannot set an arbitrary return destination.
export function mediaDirectoryParams(query) {
  const params = new URLSearchParams();
  const mode = query.get("mode");
  if (["listen", "watch"].includes(mode)) params.set("mode", mode);
  const length = query.get("length");
  if (mode === "listen" && ["short", "mid", "long"].includes(length)) params.set("length", length);
  const limit = Number(query.get("limit"));
  if (Number.isInteger(limit) && limit > 6 && limit <= 1000) params.set("limit", String(limit));
  const item = query.get("item");
  if (item && /^[\w-]{1,160}$/.test(item)) params.set("item", item);
  if (query.get("origin") === "ideas") params.set("origin", "ideas");
  return params;
}

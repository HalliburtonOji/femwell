export default function StageStatus({ state, label = "care records" }) {
  if (state.loading) return <p role="status">Opening your {label}…</p>;
  if (!state.failed) return null;
  return <div role="alert">
    <p>We couldn’t load your {label}.</p>
    <button type="button" onClick={state.retry}>Try again</button>
  </div>;
}

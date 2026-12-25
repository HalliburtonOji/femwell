import { lazy, Suspense, useRef, useState } from "react";
import ErrorBoundary from "./ErrorBoundary";

function ToolLoading({ children }) {
  return (
    <div role="status" className="fixed inset-0 z-[210] grid place-items-center pointer-events-none">
      <span className="rounded-2xl px-5 py-3 bg-white text-[#191510] shadow-lg">
        {children}
      </span>
    </div>
  );
}

export default function LazyTool({ loader, name, close, launch, ...props }) {
  const [Tool, setTool] = useState(() => lazy(loader));
  const [attempt, setAttempt] = useState(0);
  const origin = useRef(launch?.opener || document.activeElement);
  const restoreFocus = () => {
    if (origin.current?.isConnected) origin.current.focus({ preventScroll: true });
  };
  const retry = () => {
    restoreFocus();
    setTool(() => lazy(loader));
    setAttempt(n => n + 1);
  };
  const failed = (
    <div role="alert" className="fixed inset-0 z-[210] grid place-items-center pointer-events-none">
      <div className="rounded-2xl p-5 bg-white text-[#191510] shadow-lg pointer-events-auto">
        <p>We couldn’t open the {name}.</p>
        <button autoFocus type="button" className="min-h-11 px-3" onClick={retry}>Try again</button>
        <button type="button" className="min-h-11 px-3" onClick={() => { close(); restoreFocus(); }}>Dismiss</button>
      </div>
    </div>
  );
  return (
    <ErrorBoundary key={attempt} fallback={failed}>
      <Suspense fallback={<ToolLoading>Opening {name}…</ToolLoading>}>
        <Tool launch={launch} {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}

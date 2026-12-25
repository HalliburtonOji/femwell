import { Component, lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import PeerBoundary from "@/components/community/PeerBoundary";
import JournalDialog from "./JournalDialog";
import { TWIN_ENABLED } from "./twin/twinConfig";

const titles = { echo: "Echo Wall", share: "Share as an echo", witness: "Witness", ask: "Ask for a witness", twin: "Phase Twin" };
const loaders = {
  echo: () => import("./echo/EchoWall"),
  share: () => import("./echo/ShareAsEchoSheet"),
  witness: () => import("./witness/WitnessInbox"),
  ask: () => import("./witness/AskForWitnessSheet"),
  twin: () => import("./twin/PhaseTwin"),
};

// Browsers can cache a failed module fetch for the lifetime of the page.
// Give recovery a separate URL and a fresh React.lazy instance.
const recovery = {
  echo: () => import("./echo/EchoWall.jsx?retry"),
  share: () => import("./echo/ShareAsEchoSheet.jsx?retry"),
  witness: () => import("./witness/WitnessInbox.jsx?retry"),
  ask: () => import("./witness/AskForWitnessSheet.jsx?retry"),
  twin: () => import("./twin/PhaseTwin.jsx?retry"),
};

class PeerSheet extends Component {
  state = { failed: false, Panel: lazy(loaders[this.props.kind]) };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  retry = () => {
    this.setState({ failed: false, Panel: lazy(recovery[this.props.kind]) });
  };

  render() {
    const { kind, children, onClose, restoreFocus } = this.props;
    const { failed, Panel } = this.state;
    const title = titles[kind];
    const dialog = { title, onClose, restoreFocus };
    if (failed) {
      return (
        <JournalDialog {...dialog} focusSelector="[data-retry]">
          <p role="alert">We couldn’t open {title}. Please check your connection and try again.</p>
          <div className="mt-4 flex gap-3">
            <button type="button" data-retry onClick={this.retry} className="rounded-full bg-stone-900 px-5 text-white">Try again</button>
            <button type="button" onClick={onClose} className="px-4">Close</button>
          </div>
        </JournalDialog>
      );
    }
    return (
      <Suspense fallback={<JournalDialog {...dialog}>
        <p role="status">Opening {title}…</p>
        <button type="button" onClick={onClose}>Close</button>
      </JournalDialog>}>
        {children(Panel)}
      </Suspense>
    );
  }
}

// Only the peer surface crosses the age and account boundary. The originating
// entry, editor or menu stays mounted and can receive focus again on dismissal.
export function useJournalPeer(ownerId, opener) {
  const location = useLocation();
  const navigate = useNavigate();
  const [selection, setSelection] = useState(null);
  const peer = selection?.ownerId === ownerId ? selection : null;

  useEffect(() => {
    const options = new URLSearchParams(location.search).getAll("open");
    const kind = options.length === 1 ? options[0] : null;
    const valid = kind === "witness" || (kind === "twin" && TWIN_ENABLED);
    setSelection(ownerId && valid ? { ownerId, kind, direct: true } : null);
  }, [ownerId, location.search]);

  function openPeer(kind, entry, origin) {
    if (!ownerId || (kind === "twin" && !TWIN_ENABLED) || (entry && entry.user_id !== ownerId)) return false;
    setSelection({ ownerId, kind, entry, origin: origin || opener.current });
    return false;
  }

  function restoreFocus() {
    const target = peer?.origin;
    if (target?.isConnected) target.focus({ preventScroll: true });
    else document.querySelector("[data-journal-start] button")?.focus({ preventScroll: true });
  }

  function closePeer() {
    setSelection(null);
    if (peer?.direct) {
      if (window.history.state?.idx > 0) {
        navigate(-1);
        return;
      }
      const params = new URLSearchParams(location.search);
      params.delete("open");
      navigate({ ...location, search: params.toString() }, { replace: true });
    }
    requestAnimationFrame(restoreFocus);
  }

  const openInbox = () => setSelection(previous => previous && { ...previous, kind: "witness" });
  return { peer, openPeer, closePeer, restoreFocus, openInbox };
}

export default function JournalPeer({ session, user, profile, phase, cycleDay }) {
  const { peer, closePeer, restoreFocus, openInbox } = session;
  if (!peer || !user?.id || user.id !== peer.ownerId) return null;
  const { kind, entry } = peer;
  const props = { user, profile, phase, onClose: closePeer };
  return (
    <PeerSheet key={user.id + ":" + kind} kind={kind} onClose={closePeer} restoreFocus={restoreFocus}>
      {Panel => (
        <PeerBoundary nested clean ownerId={user.id} onDecline={closePeer}>
          {({ blocked }) => kind === "share" ? (
            <Panel {...props} cycleDay={cycleDay} lifeStage={profile?.life_stage}
              seedText={entry?.text || ""} sourceEntryId={entry?.id || null} restoreFocus={restoreFocus} />
          ) : (
            <JournalDialog full={kind !== "echo"} title={titles[kind]} onClose={closePeer} restoreFocus={restoreFocus}>
              {kind === "echo" && <>
                <button type="button" aria-label="Close" onClick={closePeer} className="ml-auto grid place-items-center">
                  <X size={18} aria-hidden />
                </button>
                <Panel {...props} lifeStage={profile?.life_stage} blockedAuthors={blocked} />
              </>}
              {kind !== "echo" && <Panel {...props} entry={entry} onOpenInbox={openInbox} />}
            </JournalDialog>
          )}
        </PeerBoundary>
      )}
    </PeerSheet>
  );
}

import { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { usePodcastPlayer } from '@/hooks/usePodcastPlayer';
import LazyTool from '@/components/common/LazyTool';
import { useScrollLock } from '@/utils/useScrollLock';
import './ExpandedPlayer.css';

const loadControls = () => import('./ExpandedPlayerControls');

export default function ExpandedPlayer() {
  const transport = usePodcastPlayer({ live: false });
  if (!transport?.isExpanded || !transport.currentEpisode) return null;
  return <PlayerSheet player={transport} />;
}

function PlayerSheet({ player }) {
  const modalRef = useRef(null);

  // Body scroll-lock while open (shared, ref-counted hook — replaces the old
  // ad-hoc document.body.style.overflow lock).
  useScrollLock(!!player?.isExpanded);

  // A11y: Escape closes, focus the close button on open.
  useLayoutEffect(() => {
    if (!player?.isExpanded) return;
    const returnFocus = document.activeElement;
    let navigating = false;
    const onHistory = () => {
      navigating = true;
      player.collapse();
    };
    const siblings = [...(modalRef.current?.parentElement?.children || [])]
      .filter(element => element !== modalRef.current)
      .map(element => ({ element, inert: element.inert, hidden: element.getAttribute('aria-hidden') }));
    siblings.forEach(({ element }) => { element.inert = true; element.setAttribute('aria-hidden', 'true'); });
    const handleKey = (e) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        player.collapse();
      } else if (e.key === 'Tab') {
        const controls = [...(modalRef.current?.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled)') || [])]
          .filter(control => control.getClientRects().length > 0);
        if (!controls.length) { e.preventDefault(); return; }
        const first = controls[0], last = controls[controls.length - 1];
        if (!modalRef.current?.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('popstate', onHistory);
    modalRef.current?.querySelector('[data-expanded-close]')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('popstate', onHistory);
      siblings.forEach(({ element, inert, hidden }) => {
        element.inert = inert;
        if (hidden === null) element.removeAttribute('aria-hidden'); else element.setAttribute('aria-hidden', hidden);
      });
      if (navigating) return;
      const target = returnFocus?.isConnected && returnFocus !== document.body
        ? returnFocus : document.querySelector('button[aria-label="Expand player"]');
      target?.focus?.({ preventScroll: true });
    };
  }, [player?.isExpanded]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Podcast player"
      ref={modalRef}
      className="fw-sheet-safe fw-listen-expanded"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: '#F5F4F1',
        display: 'flex',
        flexDirection: 'column',
        padding: '20px 20px calc(30px + env(safe-area-inset-bottom, 0px))',
        overflowX: 'hidden',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        WebkitOverflowScrolling: 'touch',
      }}
    >
      {/* Top row: close */}
      <div className="fw-listen-expanded__head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span>Listen · now playing</span>
        <button
          data-expanded-close
          type="button"
          onClick={player.collapse}
          aria-label="Close player"
          style={{
            width: 44,
            height: 44,
            borderRadius: 9999,
            background: '#fff',
            border: '1px solid #DFE5E1',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <LazyTool loader={loadControls} name="player" close={player.collapse} />
    </div>
  );
}

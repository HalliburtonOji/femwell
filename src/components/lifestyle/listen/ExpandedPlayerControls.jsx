import { memo } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Play, Pause, SkipBack, SkipForward, ExternalLink, Gauge, Moon } from 'lucide-react';
import { usePodcastPlayer } from '@/hooks/usePodcastPlayer';
import { FloraVisualiser } from '@/components/brand/FloraVisualiser';
import { episodeSourceUrl, mediaUrl } from './episode';

function formatTime(sec) {
  if (!sec || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = String(m - h * 60).padStart(2, '0');
    const ss = String(r).padStart(2, '0');
    return `${h}:${mm}:${ss}`;
  }
  return `${m}:${String(r).padStart(2, '0')}`;
}

const Artwork = memo(function Artwork({ image, playing, fading }) {
  return image ? <img src={image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> :
    <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'end center', padding: '0 10px 14px' }}>
      <FloraVisualiser playing={playing} fading={fading} height={110} />
    </div>;
});

export default function ExpandedPlayerControls() {
  const player = usePodcastPlayer();
  const {
    currentEpisode: ep,
    isPlaying,
    position,
    duration,
    togglePlay,
    seek,
    seekBy,
    error,
    playbackStatus,
    progressError,
    retryProgress,
    playbackRate,
    cyclePlaybackRate,
    sleepRemainingSec,
    sleepTimerMin,
    sleepAtEnd,
    sleepFading,
    setSleepTimer,
    setSleepAtEnd,
  } = player;
  const externalUrl = episodeSourceUrl(ep);
  const active = isPlaying || ['loading','buffering'].includes(playbackStatus);

  const sleepLabel = sleepAtEnd ? 'End of story' : sleepTimerMin
    ? `${Math.floor(sleepRemainingSec / 60)}:${String(sleepRemainingSec % 60).padStart(2, '0')}`
    : 'Sleep';

  const handleScrub = (e) => {
    const next = Number(e.target.value);
    seek(next);
  };

  const remaining = duration ? Math.max(0, duration - position) : 0;
  const pct = duration ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;

  return (
    <>
      {/* Album art — large square */}
      <div
        className="fw-listen-expanded__art"
        style={{
          width: '100%',
          maxWidth: 190,
          aspectRatio: '1/1',
          margin: '0 auto 14px',
          borderRadius: 24,
          overflow: 'hidden',
          background: '#E9F0EB',
          boxShadow: '0 12px 28px -18px rgba(49,69,58,0.35)',
        }}
        aria-hidden="true"
      >
        <Artwork image={mediaUrl(ep.image_url)} playing={isPlaying} fading={!!sleepFading} />
      </div>

      {/* Title + source */}
      <div style={{ textAlign: 'center', marginBottom: 14, padding: '0 8px' }}>
        <p
          style={{
            fontSize: 12,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.6px',
            color: '#42634C',
            margin: 0,
            marginBottom: 6,
            overflowWrap: "anywhere",
          }}
        >
          {ep.source_name || 'Podcast'}
        </p>
        <h2
          style={{
            fontFamily: "'Cormorant Garamond', Georgia, serif",
            fontSize: 27,
            fontWeight: 600,
            textShadow: 'none',
            color: '#51444E',
            margin: 0,
            lineHeight: 1.3,
            overflowWrap: "anywhere",
            maxWidth: 480,
            marginLeft: 'auto',
            marginRight: 'auto',
          }}
        >
          {ep.title || 'Untitled episode'}
        </h2>
      </div>

      {/* Scrubber */}
      <div style={{ width: '100%', maxWidth: 480, margin: '0 auto 12px' }}>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={1}
          value={Math.min(position, duration || 0)}
          onChange={handleScrub}
          disabled={!duration}
          aria-label="Episode progress"
          aria-valuetext={duration ? `${formatTime(position)} of ${formatTime(duration)}` : 'Duration unavailable'}
          style={{
            width: '100%',
            '--fw-progress': `${pct}%`,
            cursor: 'pointer',
          }}
        />
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            color: '#51444E',
            marginTop: 4,
          }}
        >
          <span>{formatTime(position)}</span>
          <span>{duration ? '−' + formatTime(remaining) : 'Duration unavailable'}</span>
        </div>
      </div>

      {/* Controls row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 28,
          margin: '8px 0 16px',
        }}
      >
        <button
          type="button"
          onClick={() => seekBy(-15)}
          aria-label="Skip back 15 seconds"
          style={ctrlButton}
        >
          <SkipBack size={26} aria-hidden="true" />
          <span style={ctrlLabel}>15</span>
        </button>

        <button
          type="button"
          onClick={togglePlay}
          aria-label={active ? 'Pause' : error ? 'Retry playback' : 'Play'}
          style={{
            ...ctrlButton,
            width: 72,
            height: 72,
            background: '#51444E',
            color: '#FFFFFF',
            borderRadius: 9999,
          }}
        >
          {active
            ? <Pause size={28} fill="currentColor" aria-hidden="true" />
            : <Play size={28} fill="currentColor" aria-hidden="true" style={{ marginLeft: 2 }} />}
        </button>

        <button
          type="button"
          onClick={() => seekBy(30)}
          aria-label="Skip forward 30 seconds"
          style={ctrlButton}
        >
          <SkipForward size={26} aria-hidden="true" />
          <span style={ctrlLabel}>30</span>
        </button>
      </div>

      {/* Speed + sleep + open-in-your-app row. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          marginTop: 12,
          flexWrap: 'wrap',
        }}
      >
        {/* Speed pill — cycles through 0.8x → 2.0x */}
        <button
          type="button"
          onClick={cyclePlaybackRate}
          aria-label={`Playback speed (currently ${playbackRate}x)`}
          style={pillButton}
        >
          <Gauge size={14} aria-hidden="true" />
          <span>{playbackRate}x</span>
        </button>

        {/* Sleep timer — opens a sub-menu with preset durations */}
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger
            type="button"
            aria-label={sleepAtEnd ? 'Sleep at end of story' : sleepTimerMin ? `Sleep in ${sleepLabel}` : 'Set sleep timer'}
            style={{ ...pillButton, ...(sleepTimerMin || sleepAtEnd ? activePill : null) }}
          >
            <Moon size={14} aria-hidden="true" />
            <span>{sleepLabel}</span>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content
            className="fw-listen-sleep"
            aria-labelledby={undefined}
            aria-label="Sleep timer options"
            side="top"
            sideOffset={8}
            collisionPadding={12}
            onEscapeKeyDown={event => event.stopPropagation()}
          >
            {[5, 10, 15, 30, 45, 60].map(min => (
              <DropdownMenu.Item key={min} onSelect={() => setSleepTimer(min)}
                data-selected={sleepTimerMin === min || undefined}>
                {min} min
              </DropdownMenu.Item>
            ))}
            {duration > 0 && (
              <DropdownMenu.Item onSelect={setSleepAtEnd} data-selected={sleepAtEnd || undefined}>
                End of story
              </DropdownMenu.Item>
            )}
            {(sleepTimerMin || sleepAtEnd) && (
              <DropdownMenu.Item onSelect={() => setSleepTimer(null)} className="fw-listen-sleep__cancel">
                Cancel timer
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Label className="fw-listen-sleep__note">Fades out gently.</DropdownMenu.Label>
          </DropdownMenu.Content>
        </DropdownMenu.Root>

        {externalUrl && <a
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            fontWeight: 500,
            color: '#51444E',
            textDecoration: 'none',
            padding: '6px 10px',
            minHeight: 44,
          }}
        >
          <ExternalLink size={14} aria-hidden="true" />
          Open episode
        </a>}
      </div>

      {['loading','buffering'].includes(playbackStatus) && <p role="status" style={{textAlign:'center',fontSize:15}}>{playbackStatus === 'buffering' ? 'Buffering…' : 'Starting…'}</p>}
      {progressError && <p role="status" style={{textAlign:'center',fontSize:15}}>{progressError} <button type="button" style={{minHeight:44}} onClick={progressError.includes('load') ? ()=>player.play(ep) : retryProgress}>{progressError.includes('load') ? 'Retry saved place' : 'Retry sync'}</button></p>}
      {error && (
        <p
          role="alert"
          style={{
            fontSize: 14,
            color: '#BC2E27',
            textAlign: 'center',
            margin: '16px auto 0',
            maxWidth: 360,
          }}
        >
          {error}
        </p>
      )}
    </>
  );
}

const ctrlButton = {
  position: 'relative',
  width: 56,
  height: 56,
  borderRadius: 9999,
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  color: '#7A1A12',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const ctrlLabel = {
  position: 'absolute',
  top: -6,
  right: -2,
  fontSize: 12,
  fontWeight: 700,
  background: '#E8EEE9',
  color: '#51444E',
  padding: '1px 4px',
  borderRadius: 4,
  pointerEvents: 'none',
};

const pillButton = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 9999,
  background: '#FFFFFF',
  color: '#51444E',
  border: '1px solid #DFE5E1',
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 600,
  minHeight: 44,
};

const activePill = {
  background: '#51444E',
  color: '#FFFFFF',
};

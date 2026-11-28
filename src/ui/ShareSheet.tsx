import { useMemo } from 'preact/hooks';
import { encode } from 'uqr';
import { shareUrl } from '../state/api';
import { toast } from '../state/toasts';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function QrCode({ text, size = 200 }: { text: string; size?: number }) {
  const path = useMemo(() => {
    const { data, size: n } = encode(text, { ecc: 'M', border: 2 });
    let d = '';
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, n };
  }, [text]);
  return (
    <svg class="qr" width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} role="img" aria-label="QR code to join">
      <rect width={path.n} height={path.n} fill="#fff" />
      <path d={path.d} fill="#111" shape-rendering="crispEdges" />
    </svg>
  );
}

export function ShareSheet({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const url = shareUrl(roomId);
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copied`, 'success');
    } catch {
      toast('Could not copy', 'error');
    }
  };
  const canShare = typeof navigator.share === 'function';
  return (
    <Sheet title="Invite players" onClose={onClose}>
      <div class="share">
        <QrCode text={url} />
        <p class="muted small">Scan to join, or enter the code in the app</p>
        <button class="room-code-big" onClick={() => copy(roomId, 'Code')} aria-label={`Room code ${roomId}, tap to copy`}>
          {roomId}
        </button>
        <div class="row">
          <button class="btn btn-ghost" onClick={() => copy(url, 'Link')}>
            <Icon name="copy" size={18} /> Copy link
          </button>
          {canShare && (
            <button
              class="btn btn-gold"
              onClick={() => navigator.share({ title: 'Tara Roulette', text: `Join my roulette table: ${roomId}`, url }).catch(() => {})}
            >
              <Icon name="share" size={18} /> Share
            </button>
          )}
        </div>
        <p class="muted small">
          Big screen? Open <code>{url}?watch</code> on a TV or laptop for spectator view.
        </p>
      </div>
    </Sheet>
  );
}

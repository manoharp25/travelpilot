import { useEffect, useRef } from 'react';
import { Download, X } from 'lucide-react';
import type { TripState } from '../types';
import { formatMoney } from '../agent/geo';

interface Props {
  trip: TripState;
  onClose: () => void;
}

export function ShareCardModal({ trip, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cur = trip.constraints.displayCurrency;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 1080;
    const h = 600;
    canvas.width = w;
    canvas.height = h;

    // Warm paper editorial card background
    ctx.fillStyle = '#14181f';
    ctx.fillRect(0, 0, w, h);

    // Subtle cartography arc accent
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(920, 120, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(920, 120, 190, 0, Math.PI * 2);
    ctx.stroke();

    // Brand mark
    ctx.fillStyle = '#f6f5f1';
    ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TRAVELPILOT  ·  AGENTIC TRIP REPORT', 64, 72);

    // Destination headline
    ctx.fillStyle = '#ffffff';
    ctx.font = '400 78px "Instrument Serif", Georgia, serif';
    ctx.fillText(`${trip.destination.name}, ${trip.destination.country}`, 64, 178);

    ctx.fillStyle = 'rgba(246,245,241,0.75)';
    ctx.font = '500 22px "Inter", sans-serif';
    ctx.fillText(
      `${trip.constraints.durationDays} Days  ·  ${trip.constraints.travelers} Traveler(s)  ·  ${trip.hotel.name}`,
      64,
      222
    );

    // Divider
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(64, 268);
    ctx.lineTo(w - 64, 268);
    ctx.stroke();

    // 4 Stat boxes
    const stats = [
      { label: 'ROUTE SAVED', val: `↓ ${trip.telemetry.savedDistanceKm} km`, color: '#34d399' },
      { label: 'TIME SAVED', val: `↓ ${trip.telemetry.savedTravelMin} min`, color: '#34d399' },
      { label: 'TRIP ESTIMATE', val: formatMoney(trip.totalEstimatedCostUSD, cur), color: '#ffffff' },
      { label: 'HEALTH SCORE', val: `${trip.telemetry.healthScore} / 100`, color: '#93c5fd' },
    ];

    stats.forEach((s, i) => {
      const x = 64 + i * 242;
      const y = 310;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, y, 224, 128);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '700 13px "Inter", sans-serif';
      ctx.fillText(s.label, x + 22, y + 38);
      ctx.fillStyle = s.color;
      ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(s.val, x + 22, y + 88);
    });

    // Footer disruption badge
    const handled = trip.disruptionsApplied.length;
    ctx.fillStyle = handled > 0 ? '#34d399' : 'rgba(246,245,241,0.72)';
    ctx.font = '600 20px "Inter", sans-serif';
    ctx.fillText(
      handled > 0
        ? `✓ Continuously adapted across ${handled} disruption(s): ${trip.disruptionsApplied.join(' · ')}`
        : `✓ ${trip.telemetry.indoorBackupCoveragePct}% indoor backup coverage · Zero-Key 2-opt Route Optimization`,
      64,
      512
    );

    ctx.fillStyle = 'rgba(246,245,241,0.45)';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText('Built for the Agentic AI Hackathon  ·  100% Free Open Stack', 64, 554);
  }, [trip, cur]);

  const downloadPng = () => {
    const url = canvasRef.current?.toDataURL('image/png');
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `travelpilot-${trip.destination.id}-card.png`;
    a.click();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Share Trip Snapshot">
      <div className="modal-panel" style={{ maxWidth: 800 }}>
        <div className="modal-head">
          <div>
            <h2>LinkedIn Snapshot Card</h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
              Export a crisp visual summary card of your optimized &amp; disruption-tested itinerary for LinkedIn demos.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center' }}>
          <canvas
            ref={canvasRef}
            style={{ width: '100%', height: 'auto', borderRadius: 12, border: '1px solid var(--border-hairline)' }}
          />
        </div>

        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn btn-primary" onClick={downloadPng}>
            <Download size={14} />
            Download PNG Card
          </button>
        </div>
      </div>
    </div>
  );
}

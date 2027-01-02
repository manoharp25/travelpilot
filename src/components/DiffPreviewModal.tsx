import { useState } from 'react';
import { ArrowRight, Check, ShieldCheck, X } from 'lucide-react';
import type { RecoveryBranch, TripDiff } from '../types';
import { formatMoney } from '../agent/geo';

interface Props {
  branches: RecoveryBranch[];
  onApply: (selectedDiff: TripDiff) => void;
  onDiscard: () => void;
}

export function DiffPreviewModal({ branches, onApply, onDiscard }: Props) {
  const [selectedId, setSelectedId] = useState<RecoveryBranch['id']>('balanced');
  const activeBranch = branches.find((b) => b.id === selectedId) ?? branches[0];
  const diff = activeBranch.diff;
  const cur = diff.afterTrip.constraints.displayCurrency;
  const costSign = diff.deltaCostUSD > 0 ? '+' : '';
  const kmSign = diff.deltaDistanceKm > 0 ? '+' : '';
  const minSign = diff.deltaTravelMin > 0 ? '+' : '';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="What-If Ripple Preview">
      <div className="modal-panel" style={{ maxWidth: 820 }}>
        <div className="modal-head">
          <div>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                color: '#b83227',
                marginBottom: 4,
              }}
            >
              What-If Disruption Preview · Multi-Branch Recovery
            </div>
            <h2 style={{ fontSize: 21 }}>{diff.event.label}</h2>
            <p style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 3 }}>
              Compare 3 agent-computed recovery strategies before committing changes to your trip.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onDiscard} aria-label="Close preview">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {/* 3-Branch Selector */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            {branches.map((b) => {
              const isSelected = b.id === activeBranch.id;
              const dCost = b.diff.deltaCostUSD;
              return (
                <button
                  key={b.id}
                  id={`branch-${b.id}`}
                  type="button"
                  onClick={() => setSelectedId(b.id)}
                  style={{
                    textAlign: 'left',
                    padding: '11px 13px',
                    borderRadius: 'var(--radius-sm)',
                    border: isSelected
                      ? '2px solid var(--accent-cobalt)'
                      : '1px solid var(--border-hairline)',
                    background: isSelected ? 'var(--accent-cobalt-soft)' : 'var(--bg-canvas)',
                    transition: 'all 0.14s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 13 }}>{b.label}</span>
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: b.diff.afterHealthScore >= 85 ? '#0c7457' : '#a85b08',
                      }}
                    >
                      {b.diff.afterHealthScore}/100
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                    {b.subtitle}
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, fontWeight: 600, marginTop: 6, color: dCost <= 0 ? '#0c7457' : '#a85b08' }}>
                    Cost {dCost === 0 ? '±0' : `${dCost > 0 ? '+' : ''}${formatMoney(dCost, cur)}`} · {b.diff.changes.length} diff(s)
                  </div>
                </button>
              );
            })}
          </div>

          <div className="diff-metrics-grid">
            <div className="diff-metric">
              <div className="diff-metric-label">Cost Impact</div>
              <div
                className="diff-metric-val"
                style={{ color: diff.deltaCostUSD <= 0 ? '#0c7457' : '#a85b08' }}
              >
                {diff.deltaCostUSD === 0 ? '±0' : `${costSign}${formatMoney(diff.deltaCostUSD, cur)}`}
              </div>
            </div>
            <div className="diff-metric">
              <div className="diff-metric-label">Route Distance</div>
              <div
                className="diff-metric-val"
                style={{ color: diff.deltaDistanceKm <= 0 ? '#0c7457' : '#a85b08' }}
              >
                {diff.deltaDistanceKm === 0 ? '±0 km' : `${kmSign}${diff.deltaDistanceKm} km`}
              </div>
            </div>
            <div className="diff-metric">
              <div className="diff-metric-label">Transit Time</div>
              <div
                className="diff-metric-val"
                style={{ color: diff.deltaTravelMin <= 0 ? '#0c7457' : '#a85b08' }}
              >
                {diff.deltaTravelMin === 0 ? '±0 min' : `${minSign}${diff.deltaTravelMin} min`}
              </div>
            </div>
            <div className="diff-metric">
              <div className="diff-metric-label">Health Score</div>
              <div className="diff-metric-val">
                {diff.beforeHealthScore} → {diff.afterHealthScore}
              </div>
            </div>
          </div>

          <div>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
              Causal Itinerary Diff — {activeBranch.label} ({diff.changes.length} update{diff.changes.length === 1 ? '' : 's'})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {diff.changes.map((c) => (
                <div key={c.id} className="diff-row">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      <span className="tag" style={{ marginRight: 7 }}>
                        Day {c.dayNumber}
                      </span>
                      {c.title}
                    </div>
                    <span className="tag" style={{ textTransform: 'capitalize' }}>
                      {c.kind.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="diff-arrow">
                    <span className="diff-before">{c.before}</span>
                    <ArrowRight size={13} color="#788291" />
                    <span className="diff-after">{c.after}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>Reason: {c.reason}</div>
                </div>
              ))}
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-hairline)',
              fontSize: 12,
              color: 'var(--ink-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <ShieldCheck size={15} color="#0c7457" />
            <span>
              <strong>Agent Trace logged:</strong>{' '}
              {diff.reasoningSteps.map((s) => `${s.agent} (${s.durationMs}ms)`).join(' → ')}
            </span>
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onDiscard}>
            Discard Branch
          </button>
          <button id="apply-diff-btn" className="btn btn-primary" onClick={() => onApply(diff)}>
            <Check size={14} />
            Apply {activeBranch.label}
          </button>
        </div>
      </div>
    </div>
  );
}

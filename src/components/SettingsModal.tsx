import { useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';

interface Props {
  initialKey: string;
  onSaveKey: (key: string) => void;
  onClose: () => void;
}

export function SettingsModal({ initialKey, onSaveKey, onClose }: Props) {
  const [val, setVal] = useState(initialKey);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="AI Engine Settings">
      <div className="modal-panel" style={{ maxWidth: 520 }}>
        <div className="modal-head">
          <div>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={18} color="#0f4c81" />
              Free AI Engine Settings
            </h2>
            <p style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
              TravelPilot works 100% offline/zero-key out of the box. Optionally add a free Gemini API key to upgrade conversational reasoning.
            </p>
          </div>
          <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label htmlFor="gemini-key-input">Gemini 2.5 Flash Free-Tier API Key (Optional)</label>
            <input
              id="gemini-key-input"
              type="password"
              placeholder="AIzaSy... (leave empty for Zero-Key Tool Mode)"
              value={val}
              onChange={(e) => setVal(e.target.value)}
            />
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-emerald-soft)',
              color: 'var(--accent-emerald)',
              fontSize: 12,
            }}
          >
            <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Your key is stored only in your browser&apos;s <code>localStorage</code> and sent directly to Google&apos;s free Gemini endpoint. Get a free key anytime from Google AI Studio (aistudio.google.com).
            </span>
          </div>
        </div>

        <div className="modal-foot">
          <button
            className="btn btn-ghost"
            onClick={() => {
              setVal('');
              onSaveKey('');
              onClose();
            }}
          >
            Use Zero-Key Mode
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              onSaveKey(val.trim());
              onClose();
            }}
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}

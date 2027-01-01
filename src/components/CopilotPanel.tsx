import { useRef, useState } from 'react';
import { Send, Sparkles, Wrench, X } from 'lucide-react';
import type { ChatActionButton, ChatMessage } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  loading: boolean;
  hasGeminiKey: boolean;
  onSend: (text: string) => void;
  onAction: (action: ChatActionButton) => void;
}

const QUICK_PROMPTS = [
  'What should I do tomorrow morning?',
  'Which activities are close to my hotel?',
  "Can I fit a museum into today's schedule?",
  'What happens if this booking is cancelled?',
  'What happens if my flight is delayed 3 hours?',
  'How is my budget looking?',
];

export function CopilotPanel({
  open,
  onClose,
  messages,
  loading,
  hasGeminiKey,
  onSend,
  onAction,
}: Props) {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  if (!open) return null;

  const submit = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed || loading) return;
    setInput('');
    onSend(trimmed);
    setTimeout(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
    }, 80);
  };

  return (
    <aside className="copilot-drawer" aria-label="TravelPilot AI Copilot">
      <div className="copilot-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800, fontSize: 15 }}>
            <Sparkles size={16} color="#0f4c81" />
            TravelPilot Copilot
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {hasGeminiKey ? 'Gemini 2.5 Flash Live + Tool Router' : 'Zero-Key Tool-Calling Agent Mode'}
          </div>
        </div>
        <button className="btn btn-subtle btn-sm" onClick={onClose} aria-label="Close copilot">
          <X size={15} />
        </button>
      </div>

      <div className="copilot-chips">
        {QUICK_PROMPTS.map((q) => (
          <button key={q} className="chip-prompt" onClick={() => submit(q)}>
            {q}
          </button>
        ))}
      </div>

      <div className="copilot-messages" ref={listRef}>
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <div>{m.text.replace(/\*\*/g, '')}</div>
            {m.role === 'assistant' && m.actions && m.actions.length > 0 && (
              <div className="msg-actions">
                {m.actions.map((act, i) => (
                  <button
                    key={i}
                    className="btn btn-primary btn-sm"
                    onClick={() => onAction(act)}
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            )}
            <div className="msg-meta" style={m.role === 'user' ? { color: 'rgba(255,255,255,0.75)' } : undefined}>
              <span>{m.timestamp}</span>
              {m.toolsUsed && m.toolsUsed.length > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  · <Wrench size={10} /> {m.toolsUsed.join(', ')}
                </span>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="msg assistant" style={{ color: 'var(--ink-muted)' }}>
            Reasoning across itinerary, travel matrix &amp; opening hours…
          </div>
        )}
      </div>

      <form
        className="copilot-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <input
          id="copilot-input"
          className="copilot-input"
          placeholder="Ask about schedule, fit, distance, or disruptions…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button id="copilot-send" className="btn btn-dark" type="submit" disabled={loading}>
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}

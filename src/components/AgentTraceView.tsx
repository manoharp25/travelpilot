import { Cpu } from 'lucide-react';
import type { TripState } from '../types';

interface Props {
  trip: TripState;
}

export function AgentTraceView({ trip }: Props) {
  return (
    <div className="surface-card card-pad">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Cpu size={16} color="#0f4c81" />
            Live Agentic Execution Trace
          </div>
          <div className="card-subtitle">
            Verifiable step-by-step tool log across ConstraintParser, WeatherSentinel, GeoClusterer, RouteOptimizer, HoursAuditor, BackupMatcher, and DisruptionSolver.
          </div>
        </div>
        <span className="tag">
          Trip v{trip.version} · {trip.trace.length} recorded step(s)
        </span>
      </div>

      <div className="trace-list">
        {trip.trace.map((step) => (
          <div key={step.id} className="trace-item">
            <div className={`agent-badge ${step.status === 'warning' ? 'warning' : step.status === 'fixed' ? 'fixed' : ''}`}>
              {step.agent}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{step.title}</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>{step.detail}</div>
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', textAlign: 'right', whiteSpace: 'nowrap' }}>
              <div>{step.durationMs} ms</div>
              <div>{step.timestamp}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

import { useState, useEffect } from 'react';
import { request } from '../api/client';

export default function LoadingScreen({ job }) {
  const [progress, setProgress] = useState({ stage: 'Sending investigation request…', percent: 0 });

  useEffect(() => {
    let active = true;
    let timer;
    async function poll() {
      const update = await request('/progress/' + job.id).catch(() => null);
      if (!active) return;
      if (update?.stage) setProgress(update);
      timer = setTimeout(poll, 1000);
    }
    timer = setTimeout(poll, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [job.id]);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'var(--bg-obsidian)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        fontFamily: 'var(--font-sans)',
      }}
      className="bg-tech-grid"
    >
      <div
        className="has-pin has-pin--top-left has-pin--top-right has-pin--bottom-left has-pin--bottom-right"
        style={{
          width: '100%',
          maxWidth: 540,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
          padding: '40px 36px',
          boxShadow: '0 16px 48px rgba(24, 54, 66, 0.1), 0 1px 4px rgba(24, 54, 66, 0.05)',
          position: 'relative',
        }}
      >
        {/* Top Telemetry Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 }}>
          <div className="telemetry-tag lime">
            <span className="live-dot" />
            <span>TRACE_EXECUTION // ACTIVE</span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--twilight-indigo)' }}>
            {job.label.slice(0, 30)}
          </div>
        </div>

        {/* Radar Scanner Animation (Periwinkle & Vintage Lavender - Fully Animated) */}
        <div style={{ display: 'flex', justifyContent: 'center', margin: '20px 0 32px' }}>
          <div
            style={{
              position: 'relative',
              width: 104,
              height: 104,
              borderRadius: '50%',
              border: '1.5px solid var(--vintage-lavender)',
              background: 'rgba(203, 197, 234, 0.18)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'inset 0 0 18px rgba(115, 98, 138, 0.16), 0 4px 16px rgba(49, 61, 90, 0.08)',
              overflow: 'hidden',
            }}
          >
            {/* Inner concentric rings */}
            <div
              style={{
                position: 'absolute',
                width: 68,
                height: 68,
                borderRadius: '50%',
                border: '1px dashed rgba(115, 98, 138, 0.4)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: '1px solid rgba(115, 98, 138, 0.25)',
              }}
            />

            {/* Reticle crosshair */}
            <div style={{ position: 'absolute', width: '100%', height: 1, background: 'rgba(115, 98, 138, 0.25)' }} />
            <div style={{ position: 'absolute', height: '100%', width: 1, background: 'rgba(115, 98, 138, 0.25)' }} />

            {/* Rotating radar sweep beam */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                background: 'conic-gradient(from 0deg, rgba(115, 98, 138, 0.6) 0deg, rgba(203, 197, 234, 0.3) 45deg, transparent 90deg)',
                animation: 'radarSpin 2s linear infinite',
              }}
            />

            {/* Animated Radar Blips (Simulated Entity Pings) */}
            <div
              style={{
                position: 'absolute',
                top: 26,
                left: 68,
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: 'var(--twilight-indigo)',
                boxShadow: '0 0 8px var(--periwinkle)',
                animation: 'radarPing 1.8s ease-in-out infinite',
              }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: 24,
                left: 28,
                width: 4,
                height: 4,
                borderRadius: '50%',
                background: 'var(--vintage-lavender)',
                animation: 'radarPing 2.4s ease-in-out infinite 0.7s',
              }}
            />

            {/* Center target origin */}
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: 'var(--twilight-indigo)',
                border: '1.5px solid #ffffff',
                boxShadow: '0 0 10px rgba(49, 61, 90, 0.5)',
                zIndex: 3,
              }}
            />
          </div>
        </div>

        <div role="status" style={{ color: 'var(--jet-black)', fontSize: 15, textAlign: 'center' }}>
          {progress.stage}
          <progress aria-label="Investigation progress" max={100} value={progress.percent || undefined}
            style={{ display: 'block', width: '100%', margin: '14px 0 24px', accentColor: 'var(--vintage-lavender)' }} />
        </div>

        {/* Footer info bar */}
        <div
          style={{
            borderTop: '1px solid var(--border-hairline)',
            paddingTop: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontFamily: 'var(--font-mono)',
            fontSize: 10,
            color: 'var(--text-dim)',
          }}
        >
          <span>INVESTIGATION IN PROGRESS</span>
          <span style={{ color: 'var(--vintage-lavender)', fontWeight: 700 }}>{progress.percent ? progress.percent + '%' : 'CONNECTING'}</span>
        </div>
      </div>
    </div>
  );
}

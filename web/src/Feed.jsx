import { useState } from 'react';
import { api, base } from './api.js';
import { ballClass } from './Scoreboard.jsx';

function toKey(value) {
  const pad = '='.repeat((4 - (value.length % 4)) % 4);
  return Uint8Array.from(atob((value + pad).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

function WicketAlerts() {
  const [msg, setMsg] = useState('');
  if (!('PushManager' in window) || !('serviceWorker' in navigator)) return null;
  const enable = async () => {
    try {
      if ((await Notification.requestPermission()) !== 'granted') return setMsg('Notifications are blocked in your browser settings.');
      const registration = await navigator.serviceWorker.ready;
      const { key } = await api('/api/push/key');
      const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
      await api(`${base}/push`, { body: sub.toJSON() });
      setMsg('Wicket alerts are on.');
    } catch {
      setMsg('Could not turn on alerts on this device.');
    }
  };
  return (
    <div className="alerts">
      <button className="ghost" onClick={enable}>Alert me on wickets</button>
      <span role="status">{msg}</span>
    </div>
  );
}

export default function Feed({ live }) {
  if (!live.loaded) return <p className="empty">Loading the ball-by-ball feed…</p>;
  return (
    <>
      <WicketAlerts />
      {live.summary && (
        <section className="card summary" aria-label="Innings summary">
          <h3>Innings {live.summary.innings} summary</h3>
          <p>{live.summary.summary}</p>
          <ul>{live.summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </section>
      )}
      {!live.balls.length && <p className="empty">No balls yet. The first delivery will appear here.</p>}
      <ol className="feed">
        {live.balls.map((b) => (
          <li key={b.seq} className={b.wicket ? 'wicket' : ''}>
            <span className={`chip ${ballClass(b.symbol)}`}>{b.symbol}</span>
            <div>
              <p>{b.commentary || `${b.bowler} to ${b.batter}`}{b.commentarySource === 'ai' && <span className="ai">AI</span>}</p>
              <small>Over {b.label}, innings {b.innings}, {b.score.runs}/{b.score.wickets}</small>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { api, base } from './api.js';

const BUCKETS = ['0-5', '6-10', '11+'];
const same = (a, b) => a.cycle === b.cycle && a.innings === b.innings && a.over === b.over;

export default function Predict({ live, session, login }) {
  const next = live.score?.nextOver;
  const [mine, setMine] = useState([]);
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const token = session?.token;

  const load = useCallback(() => {
    api(`${base}/leaderboard`, { token }).then((d) => setBoard(d.leaderboard)).catch((e) => setError(e.message));
    if (token) api(`${base}/predictions/mine`, { token }).then((d) => setMine(d.predictions)).catch(() => {});
    else setMine([]);
  }, [token]);
  useEffect(load, [load, live.boardVersion]);

  const picked = next && mine.find((p) => same(p, next));

  const predict = async (bucket) => {
    if (!session) return login();
    setBusy(true);
    setError('');
    try {
      await api(`${base}/predictions`, { token, body: { innings: next.innings, over: next.over, bucket } });
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
    load();
  };

  return (
    <>
      <section className="card">
        {next ? (
          <>
            <h3>Runs in over {next.over}, innings {next.innings}?</h3>
            <p className="hint">Locks when the over starts. 10 points if right, 3 if one bucket away.</p>
            <div className="buckets" role="group" aria-label="Choose a runs bucket">
              {BUCKETS.map((b) => (
                <button key={b} aria-pressed={picked?.bucket === b} disabled={busy || Boolean(picked)} onClick={() => predict(b)}>{b}</button>
              ))}
            </div>
            {picked && <p role="status">Locked in: {picked.bucket}</p>}
            {!session && <p className="hint">Log in to play.</p>}
          </>
        ) : <p className="empty">Waiting for the match…</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {mine.length > 0 && (
        <section className="card">
          <h3>Your recent picks</h3>
          <ul className="picks">
            {mine.slice(0, 5).map((p) => (
              <li key={p.id}>
                <span>Inns {p.innings}, over {p.over}: <b>{p.bucket}</b></span>
                <span>{p.status === 'scored' ? `${p.overRuns} runs, +${p.points}` : p.status === 'void' ? 'not played' : 'waiting'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h3>Leaderboard</h3>
        {!board ? <p className="empty">Loading…</p> : !board.length ? <p className="empty">No predictions yet. Be the first.</p> : (
          <table>
            <thead><tr><th scope="col">Fan</th><th scope="col">Right</th><th scope="col">Points</th></tr></thead>
            <tbody>
              {board.map((r) => (
                <tr key={r.userId} className={r.userId === session?.user.id ? 'me' : ''}>
                  <th scope="row">{r.rank}. {r.name}</th><td>{r.correct}</td><td>{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

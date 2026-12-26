import { useEffect, useState } from 'react';
import { api, base } from './api.js';

export default function Scorecard({ live }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const seq = live.balls[0]?.seq;

  useEffect(() => {
    api(`${base}/scorecard`).then((d) => { setCard(d); setError(''); }).catch((e) => setError(e.message));
  }, [seq]);

  if (!card) return <p className="empty" role={error ? 'alert' : undefined}>{error || 'Loading scorecard…'}</p>;
  return (
    <>
      {live.status !== 'live' && <p className="hint" role="status">Not connected. This is the last saved scorecard.</p>}
      {card.result && <p className="card">{card.result}</p>}
      {card.summaries.map((s) => (
        <section key={s.innings} className="card summary">
          <h3>Innings {s.innings} summary</h3>
          <p>{s.summary}</p>
          <ul>{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </section>
      ))}
      {[...card.innings].reverse().map((i) => (
        <section key={i.number} className="card">
          <h3>{i.team} <span>{i.runs}/{i.wickets} ({i.overs} ov)</span></h3>
          <table>
            <caption className="sr">{i.team} batting</caption>
            <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
            <tbody>
              {i.batters.map((b) => (
                <tr key={b.name}>
                  <th scope="row">{b.name}<small>{b.out || 'not out'}</small></th>
                  <td>{b.runs}</td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="extras">Extras {i.extras}, run rate {i.runRate.toFixed(2)}</p>
          <table>
            <caption className="sr">Bowling to {i.team}</caption>
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th></tr></thead>
            <tbody>
              {i.bowlers.map((b) => <tr key={b.name}><th scope="row">{b.name}</th><td>{b.overs}</td><td>{b.runs}</td><td>{b.wickets}</td></tr>)}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}

export const ballClass = (s) => (s === 'W' ? 'w' : s === '4' ? 'four' : s === '6' ? 'six' : /wd|nb/.test(s) ? 'extra' : '');

export default function Scoreboard({ score, loaded }) {
  if (!score) {
    return (
      <section className="board" aria-label="Scoreboard" aria-busy={!loaded}>
        <p>{loaded ? 'The score is unavailable. Reconnecting…' : 'Loading the match…'}</p>
      </section>
    );
  }
  return (
    <section className="board" aria-label="Scoreboard">
      <div className="teams">
        <h2>{score.battingTeam}</h2>
        <p>{score.firstInnings ? `${score.firstInnings.team} ${score.firstInnings.runs}/${score.firstInnings.wickets}` : `v ${score.bowlingTeam}`}</p>
      </div>
      <div className="total">
        <p className="runs">
          <span aria-hidden="true">{score.runs}<i>/{score.wickets}</i></span>
          <span className="sr">{score.runs} runs for {score.wickets} wickets</span>
        </p>
        <dl>
          <div><dt>Overs</dt><dd>{score.overs}</dd></div>
          <div><dt>Run rate</dt><dd>{score.runRate.toFixed(2)}</dd></div>
          {score.requiredRate != null && <div><dt>Required</dt><dd>{score.requiredRate.toFixed(2)}</dd></div>}
        </dl>
      </div>
      {score.result ? <p className="note">{score.result}. A new match starts shortly.</p>
        : score.need != null && <p className="note">Need {score.need} from {score.ballsLeft} balls</p>}
      <ul className="batters">
        {score.batters.map((b) => (
          <li key={b.name}>{b.name}{b.onStrike && <><span aria-hidden="true"> *</span><span className="sr"> on strike</span></>} <b>{b.runs}</b> ({b.balls})</li>
        ))}
        {score.bowler && <li className="bowler">{score.bowler.name} <b>{score.bowler.wickets}/{score.bowler.runs}</b></li>}
      </ul>
      <ol className="over" aria-label="This over">
        {score.thisOver.map((s, i) => <li key={i} className={ballClass(s)}>{s}</li>)}
      </ol>
      {/* Screen readers hear one short line per ball instead of the whole board. */}
      <p className="sr" aria-live="polite">{score.battingTeam} {score.runs} for {score.wickets} after {score.overs} overs</p>
    </section>
  );
}

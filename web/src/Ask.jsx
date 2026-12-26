import { useState } from 'react';
import { api, base } from './api.js';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const EXAMPLES = ['Who is the top scorer?', 'What is the run rate?', 'What happened in the last over?'];

export default function Ask({ session }) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  const ask = async (q, speak = false) => {
    if (!q.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { answer } = await api(`${base}/ask`, { token: session?.token, body: { question: q } });
      setLog((l) => [{ q, a: answer, id: Date.now() }, ...l].slice(0, 10));
      setQuestion('');
      if (speak && window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(answer));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  const listen = () => {
    const rec = new Recognition();
    rec.lang = 'en-IN';
    rec.onresult = (e) => ask(e.results[0][0].transcript, true);
    rec.onerror = () => setError('Could not hear you. Check microphone access and try again.');
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  return (
    <section className="card ask">
      <h3>Ask the match</h3>
      <p className="hint">Answers come only from this match's ball-by-ball data.</p>
      <form onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <label className="sr" htmlFor="ask-input">Your question</label>
        <input id="ask-input" value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} placeholder="Who has the most wickets?" />
        <button disabled={busy || !question.trim()}>Ask</button>
        {Recognition && <button type="button" className="ghost" onClick={listen} disabled={listening || busy}>{listening ? 'Listening…' : 'Speak'}</button>}
      </form>
      <div className="examples">
        {EXAMPLES.map((q) => <button key={q} className="ghost" disabled={busy} onClick={() => ask(q)}>{q}</button>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div aria-live="polite">
        {busy && <p className="hint">Checking the scorebook…</p>}
        {!log.length && !busy && <p className="empty">Ask your first question.</p>}
        {log.map((e) => <div key={e.id} className="qa"><p><b>{e.q}</b></p><p>{e.a}</p></div>)}
      </div>
    </section>
  );
}

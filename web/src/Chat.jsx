import { useEffect, useRef, useState } from 'react';
import { api, base } from './api.js';

export default function Chat({ live, session, login }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useRef(null);
  const last = live.chat.at(-1)?.id;

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`${base}/chat`, { token: session.token, body: { text } });
      setText('');
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <section className="chat">
      <ol ref={list} role="log" aria-label="Fan chat messages" tabIndex={0}>
        {!live.chat.length && <li className="empty">Quiet in the stands. Say something.</li>}
        {live.chat.map((m) => <li key={m.id}><b>{m.name}</b> {m.text}</li>)}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      {session ? (
        <form onSubmit={submit}>
          <label className="sr" htmlFor="chat-input">Message</label>
          <input id="chat-input" value={text} maxLength={280} onChange={(e) => setText(e.target.value)} placeholder="Cheer your side" autoComplete="off" />
          <button disabled={busy || !text.trim()}>Send</button>
        </form>
      ) : <button className="primary" onClick={login}>Log in to chat</button>}
    </section>
  );
}

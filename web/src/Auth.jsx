import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export default function Auth({ onDone, onClose }) {
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);

  // The native modal dialog traps focus, closes on Escape and returns focus afterwards.
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await api(`/api/auth/${mode}`, { body: Object.fromEntries(new FormData(e.target)) }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="auth-title">
      <h2 id="auth-title">{mode === 'login' ? 'Log in' : 'Create your account'}</h2>
      <form onSubmit={submit}>
        {mode === 'signup' && <label>Name<input name="name" required maxLength={40} autoComplete="nickname" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}</button>
      </form>
      <button className="link" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>
        {mode === 'login' ? 'New here? Sign up' : 'Have an account? Log in'}
      </button>
      <button className="link" onClick={() => dialog.current.close()}>Close</button>
    </dialog>
  );
}

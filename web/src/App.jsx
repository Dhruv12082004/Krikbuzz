import { useEffect, useRef, useState } from 'react';
import { useLive } from './useLive.js';
import { api } from './api.js';
import Scoreboard from './Scoreboard.jsx';
import Feed from './Feed.jsx';
import Scorecard from './Scorecard.jsx';
import Predict from './Predict.jsx';
import Chat from './Chat.jsx';
import Ask from './Ask.jsx';
import Auth from './Auth.jsx';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'];

const stored = () => {
  try { return JSON.parse(localStorage.getItem('session')); } catch { return null; }
};

export default function App() {
  const live = useLive();
  const [tab, setTab] = useState('Live');
  const [session, setSession] = useState(stored);
  const [showAuth, setShowAuth] = useState(false);
  const tabRefs = useRef({});

  const save = (s) => {
    setSession(s);
    try { s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session'); } catch { /* private mode */ }
  };

  useEffect(() => {
    if (session) api('/api/me', { token: session.token }).catch((e) => e.status === 401 && save(null));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onKey = (e) => {
    const i = TABS.indexOf(tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const name = TABS[(next + TABS.length) % TABS.length];
    setTab(name);
    tabRefs.current[name].focus();
  };

  const props = { live, session, login: () => setShowAuth(true) };

  return (
    <div className="app">
      <a className="skip" href="#panel">Skip to content</a>
      <header className="top">
        <h1>Krikbuzz <span>Live</span></h1>
        <p className={`conn ${live.status}`} role="status">{live.status === 'live' ? 'Connected' : live.status}</p>
        {session ? (
          <button className="link" onClick={() => save(null)} title={`Signed in as ${session.user.name}`}>Log out</button>
        ) : (
          <button className="link" onClick={() => setShowAuth(true)}>Log in</button>
        )}
      </header>

      <Scoreboard score={live.score} loaded={live.loaded} />

      <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={onKey}>
        {TABS.map((name) => (
          <button
            key={name} role="tab" id={`tab-${name}`} aria-controls="panel" aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1} ref={(el) => (tabRefs.current[name] = el)} onClick={() => setTab(name)}
          >{name}</button>
        ))}
      </div>

      <main id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {tab === 'Live' && <Feed {...props} />}
        {tab === 'Scorecard' && <Scorecard {...props} />}
        {tab === 'Predict' && <Predict {...props} />}
        {tab === 'Chat' && <Chat {...props} />}
        {tab === 'Ask' && <Ask {...props} />}
      </main>

      {showAuth && <Auth onClose={() => setShowAuth(false)} onDone={(s) => { save(s); setShowAuth(false); }} />}
    </div>
  );
}

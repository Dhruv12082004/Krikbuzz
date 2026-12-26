import { useEffect, useRef, useState } from 'react';
import { api, base, MATCH } from './api.js';

const KEEP = 120;

const merge = (list, ball) => {
  if (list.length && ball.seq <= list[0].seq) return list; // newest first
  return [ball, ...list].slice(0, KEEP);
};

/** One socket for the whole app: reconnects with backoff and resumes from the last seq. */
export function useLive() {
  const [state, setState] = useState({ balls: [], score: null, status: 'connecting', loaded: false, summary: null });
  const [chat, setChat] = useState([]);
  const [boardVersion, setBoardVersion] = useState(0);
  const lastSeq = useRef(null);

  // Keep the offline copy current: the score from each ball, the scorecard once an over.
  const { score } = state;
  const over = score ? `${score.cycle}.${score.innings}.${score.nextOver.over}` : '';
  useEffect(() => {
    if (!score || !navigator.onLine || !window.caches) return;
    caches.open('krikbuzz-v1')
      .then((c) => c.put(base, new Response(JSON.stringify({ id: MATCH, lastSeq: lastSeq.current, score }))))
      .catch(() => {});
  }, [score]);
  useEffect(() => {
    if (over && navigator.onLine) fetch(`${base}/scorecard`).catch(() => {});
  }, [over]);

  useEffect(() => {
    let ws;
    let retry;
    let attempts = 0;
    let closed = false;

    const loadChat = () => api(`${base}/chat`).then((d) => setChat(d.messages)).catch(() => {});

    const onMessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.type === 'hello') setState((s) => ({ ...s, score: m.score, loaded: true }));
      else if (m.type === 'ball') {
        lastSeq.current = m.seq;
        setState((s) => ({ ...s, balls: merge(s.balls, m), score: s.balls[0]?.seq >= m.seq ? s.score : m.score }));
      } else if (m.type === 'commentary') {
        setState((s) => ({
          ...s,
          balls: s.balls.map((b) => (b.seq === m.ballSeq ? { ...b, commentary: m.text, commentarySource: m.source } : b)),
        }));
      } else if (m.type === 'chat') {
        setChat((c) => (c.some((x) => x.id === m.message.id) ? c : [...c, m.message].slice(-100)));
      } else if (m.type === 'leaderboard') setBoardVersion((v) => v + 1);
      else if (m.type === 'summary') setState((s) => ({ ...s, summary: m }));
    };

    const connect = () => {
      clearTimeout(retry);
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const since = lastSeq.current === null ? '' : `&since=${lastSeq.current}`;
      ws = new WebSocket(`${proto}://${location.host}/ws?matchId=${MATCH}${since}`);
      ws.onopen = () => {
        attempts = 0;
        setState((s) => ({ ...s, status: 'live' }));
        loadChat();
        setBoardVersion((v) => v + 1);
      };
      ws.onmessage = onMessage;
      ws.onclose = () => {
        if (closed) return;
        setState((s) => ({ ...s, status: navigator.onLine ? 'reconnecting' : 'offline', loaded: true }));
        retry = setTimeout(connect, Math.min(8000, 500 * 2 ** attempts++) * (0.7 + Math.random() * 0.6));
      };
    };

    // First paint: recent history, then the socket carries on from there.
    (async () => {
      try {
        const match = await api(base);
        // Show the score even if the history request fails (for example offline).
        setState((s) => ({ ...s, score: match.score }));
        const { balls } = await api(`${base}/balls?since=${Math.max(0, match.lastSeq - 60)}`);
        lastSeq.current = balls.at(-1)?.seq ?? match.lastSeq;
        setState((s) => ({ ...s, balls: balls.reverse(), score: balls[0]?.score || match.score, loaded: true }));
      } catch {
        setState((s) => ({ ...s, loaded: true }));
      }
      if (!closed) connect();
    })();

    const online = () => { if (ws?.readyState === WebSocket.CLOSED) connect(); };
    const offline = () => ws?.close();
    addEventListener('online', online);
    addEventListener('offline', offline);
    return () => {
      closed = true;
      clearTimeout(retry);
      removeEventListener('online', online);
      removeEventListener('offline', offline);
      ws?.close();
    };
  }, []);

  return { ...state, chat, boardVersion };
}

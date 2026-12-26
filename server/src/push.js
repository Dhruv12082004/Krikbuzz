// Web push for wickets. VAPID keys are generated once and kept in the database.
import * as webpush from 'web-push';
import { query } from './db.js';
import { config } from './config.js';
import { HttpError } from './errors.js';

let publicKey;
export const vapidPublicKey = () => publicKey;

export async function initPush() {
  await query("INSERT INTO settings VALUES ('vapid', $1) ON CONFLICT DO NOTHING", [JSON.stringify(webpush.generateVAPIDKeys())]);
  const [{ value }] = await query("SELECT value FROM settings WHERE key='vapid'");
  publicKey = value.publicKey;
  webpush.setVapidDetails(`mailto:${config.adminEmail || 'admin@example.com'}`, value.publicKey, value.privateKey);
}

// Only real push services: stops the server being used to call arbitrary URLs.
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

export async function subscribe(matchId, sub) {
  let url;
  try { url = new URL(sub?.endpoint); } catch { throw new HttpError(400, 'Invalid subscription'); }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || !sub.keys?.p256dh || !sub.keys?.auth) {
    throw new HttpError(400, 'Invalid subscription');
  }
  await query('INSERT INTO push_subscriptions VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET match_id=$2, sub=$3',
    [sub.endpoint, matchId, JSON.stringify(sub)]);
}

export const unsubscribe = (endpoint) => query('DELETE FROM push_subscriptions WHERE endpoint=$1', [String(endpoint)]);

export async function onWicket({ msg }) {
  if (!msg.wicket) return;
  const subs = await query('SELECT endpoint, sub FROM push_subscriptions WHERE match_id=$1', [msg.matchId]);
  const payload = JSON.stringify({
    title: `WICKET! ${msg.batter} ${msg.wicket}`,
    body: `${msg.score.battingTeam} ${msg.score.runs}/${msg.score.wickets} (${msg.score.overs} ov)`,
  });
  await Promise.all(subs.map((s) => webpush.sendNotification(s.sub, payload, { TTL: 60, timeout: 5000 })
    .catch((e) => (e.statusCode === 404 || e.statusCode === 410 ? unsubscribe(s.endpoint) : null))));
}

export const MATCH = 'demo';
export const base = `/api/matches/${MATCH}`;

export async function api(path, { body, token, method } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('You seem to be offline. Try again when you reconnect.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

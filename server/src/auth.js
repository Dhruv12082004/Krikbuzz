import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';
import { allow } from './ratelimit.js';
import { HttpError } from './errors.js';

const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const actual = await scryptAsync(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });
const session = (u) => ({
  token: jwt.sign({ sub: String(u.id) }, config.jwtSecret, { expiresIn: '7d', algorithm: 'HS256' }),
  user: publicUser(u),
});

export async function signup(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new HttpError(400, 'Enter a valid email');
  if (!name || name.length > 40) throw new HttpError(400, 'Name must be 1 to 40 characters');
  if (password.length < 6 || password.length > 128) throw new HttpError(400, 'Password must be 6 to 128 characters');
  // The admin address can only be created by the server at boot. Role is never read from the request.
  if (email === config.adminEmail) throw new HttpError(409, 'Email already registered');
  const [user] = await query(
    'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *',
    [email, name, await hashPassword(password)],
  );
  if (!user) throw new HttpError(409, 'Email already registered');
  return session(user);
}

export async function login(body, ip) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password.slice(0, 128) : '';
  if (!(await allow(`login:${ip}:${email}`, 10, 60000))) throw new HttpError(429, 'Too many attempts. Wait a minute.');
  const [user] = await query('SELECT * FROM users WHERE email=$1', [email]);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  return session(user);
}

export async function userFromRequest(req) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) return null;
  try {
    const { sub } = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    // Role comes from the database on each request, never from the token.
    const [user] = await query('SELECT id, email, name, role FROM users WHERE id=$1', [Number(sub)]);
    return user || null;
  } catch {
    return null;
  }
}

export const requireRole = (...roles) => async (req, _res, next) => {
  req.user = await userFromRequest(req);
  if (!req.user) throw new HttpError(401, 'Log in to continue');
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have access to this');
  next();
};

export async function ensureAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  await query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1,'Admin',$2,'admin')
     ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=EXCLUDED.password_hash`,
    [config.adminEmail, await hashPassword(config.adminPassword)],
  );
}

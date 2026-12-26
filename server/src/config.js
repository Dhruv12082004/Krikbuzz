const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const env = process.env;

if (env.NODE_ENV === 'production' && !env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const config = {
  port: num(env.PORT, 3000),
  databaseUrl: env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz',
  redisUrl: env.REDIS_URL || '',
  jwtSecret: env.JWT_SECRET || 'dev-only-secret',
  adminEmail: (env.ADMIN_EMAIL || '').toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || '',
  ballIntervalMs: num(env.BALL_INTERVAL_MS, 2500),
  // Old balls are pruned so a 24x7 demo does not fill a small database. 0 keeps everything.
  retainBalls: num(env.RETAIN_BALLS, 50000),
  simEnabled: env.SIM_ENABLED !== 'false',
  llm: {
    baseUrl: (env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
    apiKey: env.LLM_API_KEY || '',
    model: env.LLM_MODEL || 'openai/gpt-oss-20b',
    reasoningEffort: env.LLM_REASONING_EFFORT ?? 'low',
    rpm: num(env.LLM_RPM, 25),
    commentaryPerDay: num(env.LLM_COMMENTARY_PER_DAY, 200),
    commentaryEveryMs: num(env.LLM_COMMENTARY_EVERY_MS, 6000),
  },
};

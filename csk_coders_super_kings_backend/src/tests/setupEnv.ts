// Runs in every test worker before modules load. Real env vars win (dotenv never overrides).
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'true';
process.env.JWT_SECRET ||= 'test-only-jwt-secret-test-only-jwt-secret';
process.env.TOKEN_ENC_KEY ||= 'ab'.repeat(32);
// Tests never call the hosted models: they fake fetch or pass their own config. Blank keys win over the
// ones in .env (dotenv never overrides), so a real key there can't make tests flaky or spend its quota.
process.env.GEMINI_API_KEY = '';
process.env.GROQ_API_KEY = '';
// API encryption tests: a fixed key ring (the layer itself stays DISABLED unless a test turns it on)
process.env.ENC_KEYS ||= JSON.stringify({ 'test-key-1': Buffer.alloc(32, 7).toString('base64') });

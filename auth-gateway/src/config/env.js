const Joi = require('joi');

const envSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3000),

  // JWT
  JWT_PRIVATE_KEY_PATH: Joi.string().required(),
  JWT_PUBLIC_KEY_PATH: Joi.string().required(),
  JWT_ACCESS_TTL: Joi.string().default('15m'),
  JWT_REFRESH_TTL: Joi.string().default('7d'),

  // Redis
  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),

  // Kafka
  KAFKA_BROKERS: Joi.string().required(),
  KAFKA_CLIENT_ID: Joi.string().default('auth-gateway'),
  KAFKA_TOPIC_AUTH_EVENTS: Joi.string().default('auth.events'),

  // OAuth2 - Google
  GOOGLE_CLIENT_ID: Joi.string().required(),
  GOOGLE_CLIENT_SECRET: Joi.string().required(),
  GOOGLE_CALLBACK_URL: Joi.string().uri().required(),

  // OAuth2 - GitHub
  GITHUB_CLIENT_ID: Joi.string().required(),
  GITHUB_CLIENT_SECRET: Joi.string().required(),
  GITHUB_CALLBACK_URL: Joi.string().uri().required(),

  // CORS
  ALLOWED_ORIGINS: Joi.string().required(),

  // gRPC
  GRPC_USER_SERVICE_URL: Joi.string().required(),
  GRPC_TLS_CA_CERT_PATH: Joi.string().required(),
  GRPC_TLS_CLIENT_CERT_PATH: Joi.string().required(),
  GRPC_TLS_CLIENT_KEY_PATH: Joi.string().required(),

  // Rate Limiting
  RATE_LIMIT_LOGIN_MAX_ATTEMPTS: Joi.number().default(5),
  RATE_LIMIT_LOGIN_WINDOW_MS: Joi.number().default(15 * 60 * 1000),
}).unknown(true); // allow system env vars (PATH, HOME, etc.)

function validateEnv() {
  const { error, value } = envSchema.validate(process.env, { abortEarly: false });
  if (error) {
    const missing = error.details.map(d => d.message).join('\n  ');
    throw new Error(`Environment validation failed:\n  ${missing}`);
  }
  return value;
}

module.exports = { validateEnv };

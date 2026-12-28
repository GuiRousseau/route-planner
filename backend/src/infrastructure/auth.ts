import { Database } from 'bun:sqlite';
import { chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';

type Method = 'password' | 'google' | 'apple';

interface ProviderCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AuthConfig {
  baseURL: string;
  secret: string;
  databaseDirectory: string;
  google?: ProviderCredentials;
  apple?: ProviderCredentials;
  deleteUserData?: (userId: string) => Promise<void>;
}

export async function createAuthService(config: AuthConfig) {
  if (config.databaseDirectory !== ':memory:') {
    await mkdir(config.databaseDirectory, { recursive: true, mode: 0o700 });
  }

  async function createMethod(method: Method) {
    const path = config.databaseDirectory === ':memory:'
      ? ':memory:'
      : join(config.databaseDirectory, `${method}.sqlite`);
    const database = new Database(path, { create: true });
    if (path !== ':memory:') await chmod(path, 0o600);
    const auth = betterAuth({
      appName: 'Route Planner',
      baseURL: config.baseURL,
      basePath: `/api/auth/${method}`,
      secret: config.secret,
      database,
      telemetry: { enabled: false },
      trustedOrigins: ['https://appleid.apple.com'],
      emailAndPassword: { enabled: method === 'password', minPasswordLength: 12 },
      socialProviders: {
        ...(method === 'google' && config.google ? { google: config.google } : {}),
        ...(method === 'apple' && config.apple ? { apple: config.apple } : {}),
      },
      account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
      user: {
        deleteUser: {
          enabled: true,
          beforeDelete: async (user) => {
            await config.deleteUserData?.(`${method}:${user.id}`);
          },
        },
      },
      advanced: {
        disableOriginCheck: false,
        ipAddress: { ipAddressHeaders: ['x-route-planner-client-ip'] },
      },
      rateLimit: { enabled: true, storage: 'database', window: 60, max: 30 },
    });
    const migrations = await getMigrations(auth.options);
    await migrations.runMigrations();
    return auth;
  }

  const password = await createMethod('password');
  const google = await createMethod('google');
  const apple = await createMethod('apple');
  const methods = { password, google, apple };

  async function getPrincipal(headers: Headers) {
    for (const method of ['password', 'google', 'apple'] as const) {
      const session = await methods[method].api.getSession({ headers });
      if (session) return { userId: `${method}:${session.user.id}`, method, email: session.user.email };
    }
    return null;
  }

  return { ...methods, getPrincipal };
}

export type AuthService = Awaited<ReturnType<typeof createAuthService>>;

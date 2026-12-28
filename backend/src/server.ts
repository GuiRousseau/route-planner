import { createApp } from './infrastructure/create-app.ts';
import { createAuthService, type AuthConfig } from './infrastructure/auth.ts';

const PORT = 3000;

async function main(): Promise<void> {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  let auth;
  if (secret || baseURL) {
    if (!secret || secret.length < 32 || !baseURL) {
      throw new Error('BETTER_AUTH_URL and BETTER_AUTH_SECRET (at least 32 characters) are required together');
    }
    const url = new URL(baseURL);
    if (url.origin !== baseURL || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) {
      throw new Error('BETTER_AUTH_URL must be an HTTPS origin (HTTP is allowed for localhost development)');
    }
    const provider = (name: 'GOOGLE' | 'APPLE') => {
      const clientId = process.env[`${name}_CLIENT_ID`];
      const clientSecret = process.env[`${name}_CLIENT_SECRET`];
      if (Boolean(clientId) !== Boolean(clientSecret)) throw new Error(`${name} credentials must be configured together`);
      return clientId && clientSecret ? { clientId, clientSecret } : undefined;
    };
    const config: AuthConfig = {
      baseURL, secret,
      databaseDirectory: process.env.AUTH_DATABASE_DIR ?? 'data/auth',
      google: provider('GOOGLE'), apple: provider('APPLE'),
    };
    auth = await createAuthService(config);
  } else {
    console.warn('Authentication is disabled: configure BETTER_AUTH_URL and BETTER_AUTH_SECRET to enable accounts.');
  }
  const app = await createApp(undefined, auth);
  app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}

main().catch((error: unknown) => {
  console.error('Server startup failed:', error);
  process.exitCode = 1;
});

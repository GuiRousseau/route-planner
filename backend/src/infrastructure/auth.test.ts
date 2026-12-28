import { describe, expect, it } from 'bun:test';
import { createAuthService } from './auth.ts';

const secret = 'a-test-secret-with-at-least-32-characters';

describe('account authentication', () => {
  it('registers, validates the session, signs out and signs in again', async () => {
    const auth = await createAuthService({ baseURL: 'http://localhost:3000', secret, databaseDirectory: ':memory:' });
    const signUp = await auth.password.handler(new Request('http://localhost:3000/api/auth/password/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Runner', email: 'runner@example.com', password: 'strong-password-123' }),
    }));
    expect(signUp.status).toBe(200);
    const cookie = signUp.headers.get('set-cookie')!.split(';')[0];
    const principal = await auth.getPrincipal(new Headers({ cookie }));
    expect(principal?.userId).toBeTruthy();

    const signOut = await auth.password.handler(new Request('http://localhost:3000/api/auth/password/sign-out', {
      method: 'POST',
      headers: { cookie, origin: 'http://localhost:3000' },
    }));
    expect(signOut.status).toBe(200);
    expect(await auth.getPrincipal(new Headers({ cookie }))).toBeNull();

    const signIn = await auth.password.handler(new Request('http://localhost:3000/api/auth/password/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ email: 'runner@example.com', password: 'strong-password-123' }),
    }));
    expect(signIn.status).toBe(200);
    expect((await auth.getPrincipal(new Headers({ cookie: signIn.headers.get('set-cookie')!.split(';')[0] })))?.userId)
      .toBe(principal?.userId);
  });

  it('rejects invalid credentials and refuses credential sign-up in social stores', async () => {
    const auth = await createAuthService({ baseURL: 'http://localhost:3000', secret, databaseDirectory: ':memory:' });
    const request = (path: string) => new Request(`http://localhost:3000/api/auth/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Runner', email: 'runner@example.com', password: 'wrong-password' }),
    });
    expect((await auth.password.handler(request('password/sign-in/email'))).status).toBe(401);
    expect((await auth.google.handler(request('google/sign-up/email'))).status).not.toBe(200);
    expect((await auth.apple.handler(request('apple/sign-up/email'))).status).not.toBe(200);
  });

  it('keeps identical email addresses in independent provider stores', async () => {
    const auth = await createAuthService({ baseURL: 'http://localhost:3000', secret, databaseDirectory: ':memory:' });
    const email = 'same@example.com';
    const createSocial = async (method: 'google' | 'apple') => {
      const context = await auth[method].$context;
      return context.internalAdapter.createOAuthUser(
        { name: 'Runner', email, emailVerified: true },
        { providerId: method, accountId: `${method}-subject` },
      );
    };
    const google = await createSocial('google');
    const apple = await createSocial('apple');
    const passwordContext = await auth.password.$context;
    expect(await passwordContext.internalAdapter.findUserByEmail(email)).toBeNull();
    expect(google.user.id).not.toBe(apple.user.id);
    expect((await (await auth.google.$context).internalAdapter.findUserByEmail(email))?.user.id).toBe(google.user.id);
    expect((await (await auth.apple.$context).internalAdapter.findUserByEmail(email))?.user.id).toBe(apple.user.id);
  });

  it('uses the correct isolated OAuth callback for each provider', async () => {
    const auth = await createAuthService({
      baseURL: 'https://routes.example.com', secret, databaseDirectory: ':memory:',
      google: { clientId: 'google-client', clientSecret: 'google-secret' },
      apple: { clientId: 'apple-client', clientSecret: 'apple-secret' },
    });
    for (const method of ['google', 'apple'] as const) {
      const response = await auth[method].handler(new Request(`https://routes.example.com/api/auth/${method}/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://routes.example.com' },
        body: JSON.stringify({ provider: method, callbackURL: '/' }),
      }));
      expect(response.status).toBe(200);
      const result = await response.json() as { url: string };
      expect(new URL(result.url).searchParams.get('redirect_uri')).toBe(`https://routes.example.com/api/auth/${method}/callback/${method}`);
    }
  });

  it('rejects untrusted origins and rate-limits repeated sign-in attempts', async () => {
    const auth = await createAuthService({ baseURL: 'http://localhost:3000', secret, databaseDirectory: ':memory:' });
    const signIn = (origin: string) => auth.password.handler(new Request('http://localhost:3000/api/auth/password/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, 'x-route-planner-client-ip': '192.0.2.10' },
      body: JSON.stringify({ email: 'unknown@example.com', password: 'wrong-password' }),
    }));
    expect((await signIn('https://untrusted.example')).status).toBe(403);
    const statuses = [];
    for (let attempt = 0; attempt < 5; attempt++) statuses.push((await signIn('http://localhost:3000')).status);
    expect(statuses).toContain(429);
  });

  it('aborts deletion when cleanup fails and retries cleanup before deleting', async () => {
    let attempts = 0;
    const auth = await createAuthService({
      baseURL: 'http://localhost:3000', secret, databaseDirectory: ':memory:',
      deleteUserData: async () => { if (++attempts === 1) throw new Error('cleanup failed'); },
    });
    const signUp = await auth.password.handler(new Request('http://localhost:3000/api/auth/password/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Runner', email: 'runner@example.com', password: 'strong-password-123' }),
    }));
    const cookie = signUp.headers.get('set-cookie')!.split(';')[0];
    const deleteRequest = () => new Request('http://localhost:3000/api/auth/password/delete-user', {
      method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ password: 'strong-password-123' }),
    });
    expect((await auth.password.handler(deleteRequest())).status).not.toBe(200);
    expect(await auth.getPrincipal(new Headers({ cookie }))).not.toBeNull();
    expect((await auth.password.handler(deleteRequest())).status).toBe(200);
    expect(attempts).toBe(2);
    expect(await auth.getPrincipal(new Headers({ cookie }))).toBeNull();
  });
});

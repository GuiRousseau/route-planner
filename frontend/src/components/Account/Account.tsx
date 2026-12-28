import { useEffect, useState } from 'react';
import { Alert, Box, Button, Container, Stack, TextField, Typography } from '@mui/material';

type Method = 'password' | 'google' | 'apple';
interface Session { method: Method; email: string }

export function Account() {
  const [session, setSession] = useState<Session | null>(null);
  const [available, setAvailable] = useState(true);
  const [mode, setMode] = useState<'closed' | 'sign-in' | 'register'>('closed');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadSession() {
    const response = await fetch('/api/account/session');
    if (!response.ok) throw new Error('Accounts are unavailable.');
    setSession(await response.json());
  }

  useEffect(() => {
    loadSession().catch(() => setAvailable(false));
  }, []);

  async function post(method: Method, path: string, body: object = {}) {
    const response = await fetch(`/api/auth/${method}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('Account request failed. Check your details and try again.');
    return response;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await post('password', mode === 'register' ? 'sign-up/email' : 'sign-in/email',
        mode === 'register' ? { email, password, name: email } : { email, password });
      setPassword('');
      setMode('closed');
      await loadSession();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Account request failed.');
    } finally {
      setBusy(false);
    }
  }

  async function socialSignIn(method: 'google' | 'apple') {
    setBusy(true);
    setError('');
    try {
      const response = await post(method, 'sign-in/social', { provider: method, callbackURL: '/' });
      const result: { url?: string } = await response.json();
      if (!result.url) throw new Error('Sign-in is unavailable for this provider.');
      window.location.assign(result.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Account request failed.');
      setBusy(false);
    }
  }

  async function accountAction(action: 'sign-out' | 'delete-user') {
    if (!session || (action === 'delete-user' && !window.confirm('Permanently delete your account?'))) return;
    setBusy(true);
    setError('');
    try {
      await post(session.method, action, action === 'delete-user' && session.method === 'password' ? { password } : {});
      setSession(null);
      setPassword('');
      setDeleting(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Account request failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container maxWidth="sm">
      <Box sx={{ pt: 2 }}>
        {!available ? (
          <Alert severity="info" role="status">Accounts are unavailable. You can still plan routes as a guest.</Alert>
        ) : session ? (
          <Stack spacing={1}>
            <Typography>Signed in as {session.email}</Typography>
            <Stack direction="row" spacing={1}>
              <Button disabled={busy} onClick={() => accountAction('sign-out')}>Sign out</Button>
              <Button disabled={busy} color="error" onClick={() => session.method === 'password' ? setDeleting(true) : accountAction('delete-user')}>Delete account</Button>
            </Stack>
            {deleting && (
              <Box component="form" onSubmit={(event) => { event.preventDefault(); void accountAction('delete-user'); }}>
                <Stack spacing={1}>
                  <TextField label="Confirm password" type="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
                  <Button type="submit" disabled={busy} color="error">Permanently delete account</Button>
                  <Button onClick={() => { setDeleting(false); setPassword(''); }}>Cancel</Button>
                </Stack>
              </Box>
            )}
          </Stack>
        ) : (
          <Stack spacing={1}>
            <Stack direction="row" spacing={1}>
              <Button onClick={() => setMode('sign-in')}>Sign in</Button>
              <Button onClick={() => setMode('register')}>Create account</Button>
            </Stack>
            {mode !== 'closed' && (
              <>
                <Box component="form" onSubmit={submit}>
                  <Stack spacing={1}>
                    <TextField label="Email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
                    <TextField label="Password" type="password" required helperText={mode === 'register' ? 'At least 12 characters' : undefined} value={password} onChange={(event) => setPassword(event.target.value)} />
                    <Button type="submit" disabled={busy}>{mode === 'register' ? 'Register' : 'Sign in with email'}</Button>
                  </Stack>
                </Box>
                <Stack direction="row" spacing={1}>
                  <Button disabled={busy} onClick={() => socialSignIn('google')}>Continue with Google</Button>
                  <Button disabled={busy} onClick={() => socialSignIn('apple')}>Continue with Apple</Button>
                </Stack>
              </>
            )}
          </Stack>
        )}
        {error && <Alert severity="error">{error}</Alert>}
      </Box>
    </Container>
  );
}

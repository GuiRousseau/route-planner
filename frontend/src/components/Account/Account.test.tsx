import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Account } from './Account';

describe('Account', () => {
  it('lets a guest register without hiding route planning', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => null })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ method: 'password', email: 'runner@example.com' }) });
    global.fetch = fetchMock;
    render(<Account />);
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'runner@example.com' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'strong-password-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    await screen.findByText('Signed in as runner@example.com');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/password/sign-up/email', expect.objectContaining({ method: 'POST' }));
  });

  it('shows account errors without replacing the guest experience', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    render(<Account />);
    await waitFor(() => expect(screen.getByText('Accounts are unavailable. You can still plan routes as a guest.')).toBeInTheDocument());
  });

  it('asks for the password before deleting a password account', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ method: 'password', email: 'runner@example.com' }) })
      .mockResolvedValueOnce({ ok: true });
    global.fetch = fetchMock;
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Account />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: 'strong-password-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Permanently delete account' }));
    await screen.findByRole('button', { name: 'Create account' });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/password/delete-user', expect.objectContaining({
      body: JSON.stringify({ password: 'strong-password-123' }),
    }));
    confirm.mockRestore();
  });
});

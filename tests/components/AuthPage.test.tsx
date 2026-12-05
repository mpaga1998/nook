// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const auth = vi.hoisted(() => ({
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOAuth: vi.fn(),
}));
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: { auth } }));
vi.mock('../../src/lib/analytics', () => ({ track: vi.fn() }));

import { AuthPage } from '../../src/features/auth/AuthPage';

function renderAt(path = '/signin?next=/map') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthPage />
    </MemoryRouter>,
  );
}

describe('AuthPage', () => {
  beforeEach(() => {
    Object.values(auth).forEach((f) => f.mockReset());
  });

  it('signs up with only username, email, password and two confirmations', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    renderAt();
    await userEvent.click(screen.getByRole('button', { name: 'Create an account' }));
    expect(screen.queryByPlaceholderText('First name')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Date of birth')).not.toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText('Username'), 'ana');
    await userEvent.type(screen.getByPlaceholderText('Email'), 'ana@example.com');
    await userEvent.type(screen.getByPlaceholderText('Password'), 'secret-pass');
    const submit = screen.getByRole('button', { name: 'Sign up' });
    await userEvent.click(screen.getByLabelText(/I agree to the/));
    expect(submit).toBeDisabled();
    await userEvent.click(screen.getByLabelText("I'm 18 or older"));
    expect(submit).toBeEnabled();
    await userEvent.click(submit);

    expect(auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      email: 'ana@example.com',
      options: expect.objectContaining({
        data: { username: 'ana', adult_confirmed: true, terms_accepted: true },
      }),
    }));
  });

  it('starts Google sign-in and returns to the page the guest came from', async () => {
    auth.signInWithOAuth.mockResolvedValue({ error: null });
    renderAt('/signin?next=/map');
    await userEvent.click(screen.getByRole('button', { name: /Continue with Google/ }));
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/map` },
    });
  });
});

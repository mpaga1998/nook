// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({
  pushSupport: vi.fn(),
  currentSubscription: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
  loadPrefs: vi.fn(),
  savePrefs: vi.fn(),
}));
vi.mock('../../src/features/notifications/pushApi', async (orig) => ({
  ...(await orig<typeof import('../../src/features/notifications/pushApi')>()),
  ...api,
}));
vi.mock('../../src/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PushSettings } from '../../src/features/notifications/PushSettings';
import { DEFAULT_PREFS } from '../../src/features/notifications/pushApi';

describe('PushSettings', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.pushSupport.mockReturnValue('ok');
    api.loadPrefs.mockResolvedValue(DEFAULT_PREFS);
    api.savePrefs.mockResolvedValue(undefined);
  });

  it('turns push on, then shows the per-type settings', async () => {
    api.currentSubscription.mockResolvedValue(null);
    api.enablePush.mockResolvedValue(undefined);
    render(<PushSettings />);
    const toggle = await screen.findByRole('switch', { name: 'Push notifications on this device' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(api.enablePush).toHaveBeenCalled();
    expect(await screen.findByRole('checkbox', { name: 'Likes on my pins' })).toBeChecked();
  });

  it('saves a turned-off kind', async () => {
    api.currentSubscription.mockResolvedValue({ endpoint: 'https://push.example.com/1' });
    render(<PushSettings />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'New followers' }));
    expect(api.savePrefs).toHaveBeenCalledWith({ ...DEFAULT_PREFS, push_follow: false });
  });

  it('tells iPhone users to add nook to the home screen first', () => {
    api.pushSupport.mockReturnValue('needs-install');
    render(<PushSettings />);
    expect(screen.getByText(/add nook to your home screen first/)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('stays hidden until push is set up', () => {
    api.pushSupport.mockReturnValue('unconfigured');
    const { container } = render(<PushSettings />);
    expect(container).toBeEmptyDOMElement();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SocialExtractResult } from '../../src/features/import/socialImportApi';

const extractFromUrl = vi.fn();
vi.mock('../../src/features/import/socialImportApi', async (orig) => ({
  ...(await orig<typeof import('../../src/features/import/socialImportApi')>()),
  extractFromUrl: (...a: unknown[]) => extractFromUrl(...a),
}));

import { ImportFromLinkModal } from '../../src/features/import/ImportFromLinkModal';
import { PlatformUnavailableError } from '../../src/features/import/socialImportApi';

const URL_IN = 'https://www.tiktok.com/@ana/video/123';

const result: SocialExtractResult = {
  platform: 'tiktok',
  attribution: { sourceUrl: URL_IN, author: 'ana' },
  candidates: [
    { name: 'Pastéis de Belém', lat: 38.69, lng: -9.2, type: 'food', context: 'best custard tarts', confidence: 'high', city: 'Lisbon' },
    { name: 'Alfama', lat: 38.71, lng: -9.13, type: 'sight', context: 'wander the alleys', confidence: 'medium' },
  ],
};

function renderModal(withShare = true) {
  const props = {
    onClose: vi.fn(),
    onPlaceSelected: vi.fn(),
    onShareAsPin: withShare ? vi.fn().mockResolvedValue(undefined) : undefined,
  };
  render(<ImportFromLinkModal {...props} />);
  return props;
}

async function submitUrl() {
  await userEvent.type(screen.getByPlaceholderText('https://www.tiktok.com/...'), URL_IN);
  await userEvent.click(screen.getByRole('button', { name: /Find places/ }));
}

describe('ImportFromLinkModal', () => {
  beforeEach(() => {
    extractFromUrl.mockReset();
  });

  it('keeps Find places disabled until a URL is entered', async () => {
    renderModal();
    const find = screen.getByRole('button', { name: /Find places/ });
    expect(find).toBeDisabled();
    await userEvent.type(screen.getByPlaceholderText('https://www.tiktok.com/...'), '   ');
    expect(find).toBeDisabled();
  });

  it('lists the places found, with the post credited', async () => {
    extractFromUrl.mockResolvedValue(result);
    renderModal();
    await submitUrl();
    expect(extractFromUrl).toHaveBeenCalledWith(URL_IN);
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(screen.getByText('Specific venue')).toBeInTheDocument();
    expect(screen.getByText('Area / neighbourhood')).toBeInTheDocument();
    expect(screen.getByText(/@ana/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View original post/ })).toHaveAttribute('href', URL_IN);
  });

  it('saves the picked place, then shares it as a public pin', async () => {
    extractFromUrl.mockResolvedValue(result);
    const props = renderModal();
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: /Alfama/ }));
    expect(props.onPlaceSelected).toHaveBeenCalledWith(result.candidates[1], result.attribution);
    expect(screen.getByText('Alfama saved to My Map')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Share publicly/ }));
    expect(props.onShareAsPin).toHaveBeenCalledWith(result.candidates[1], result.attribution, 'tiktok');
    expect(await screen.findByText(/Shared! Other travelers/)).toBeInTheDocument();
  });

  it('offers a retry when sharing fails', async () => {
    extractFromUrl.mockResolvedValue(result);
    const props = renderModal();
    props.onShareAsPin!.mockRejectedValueOnce(new Error('moderation'));
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: /Alfama/ }));
    await userEvent.click(screen.getByRole('button', { name: /Share publicly/ }));
    expect(await screen.findByText(/Couldn't publish the pin/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try sharing again/ })).toBeInTheDocument();
  });

  it('hides the share offer when the parent does not support it', async () => {
    extractFromUrl.mockResolvedValue(result);
    renderModal(false);
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: /Alfama/ }));
    expect(screen.queryByRole('button', { name: /Share publicly/ })).not.toBeInTheDocument();
  });

  it('explains when no places were found', async () => {
    extractFromUrl.mockResolvedValue({ ...result, candidates: [] });
    renderModal();
    await submitUrl();
    expect(await screen.findByText('No specific places found')).toBeInTheDocument();
  });

  it('shows platform errors and goes back to the input', async () => {
    extractFromUrl.mockImplementation(async () => {
      throw new PlatformUnavailableError('Instagram needs a login.');
    });
    renderModal();
    await submitUrl();
    expect(await screen.findByText('Platform not available')).toBeInTheDocument();
    expect(screen.getByText('Instagram needs a login.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try another link' }));
    expect(screen.getByPlaceholderText('https://www.tiktok.com/...')).toHaveValue('');
  });

  it('closes on Escape and on the close button', async () => {
    const props = renderModal();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close import modal' }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(2));
  });
});

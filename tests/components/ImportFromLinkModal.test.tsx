// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SocialExtractResult } from '../../src/features/import/socialImportApi';

const extractFromUrl = vi.fn();
const extractFromScreenshot = vi.fn();
vi.mock('../../src/features/import/socialImportApi', async (orig) => ({
  ...(await orig<typeof import('../../src/features/import/socialImportApi')>()),
  extractFromUrl: (...a: unknown[]) => extractFromUrl(...a),
  extractFromScreenshot: (...a: unknown[]) => extractFromScreenshot(...a),
}));
const takeSharedImage = vi.fn();
vi.mock('../../src/features/import/shareTarget', async (orig) => ({
  ...(await orig<typeof import('../../src/features/import/shareTarget')>()),
  takeSharedImage: () => takeSharedImage(),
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

function renderModal(withShare = true, initialRequest: string | null = null) {
  const props = {
    onClose: vi.fn(),
    onPlaceSelected: vi.fn(),
    onShareAsPin: withShare ? vi.fn().mockResolvedValue(undefined) : undefined,
    initialRequest,
  };
  render(<ImportFromLinkModal {...props} />);
  return props;
}

async function submitUrl() {
  await userEvent.type(screen.getByPlaceholderText('https://www.pinterest.com/pin/...'), URL_IN);
  await userEvent.click(screen.getByRole('button', { name: /Find places/ }));
}

describe('ImportFromLinkModal', () => {
  beforeEach(() => {
    extractFromUrl.mockReset();
    extractFromScreenshot.mockReset();
    takeSharedImage.mockReset();
  });

  it('keeps Find places disabled until a URL is entered', async () => {
    renderModal();
    const find = screen.getByRole('button', { name: /Find places/ });
    expect(find).toBeDisabled();
    await userEvent.type(screen.getByPlaceholderText('https://www.pinterest.com/pin/...'), '   ');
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
    expect(props.onPlaceSelected).toHaveBeenCalledWith(result.candidates[1], result.attribution, 'tiktok');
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
    expect(await screen.findByText('Use a screenshot for this one')).toBeInTheDocument();
    expect(screen.getByText('Instagram needs a login.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try another link' }));
    expect(screen.getByPlaceholderText('https://www.pinterest.com/pin/...')).toHaveValue('');
  });

  it('closes on Escape and on the close button', async () => {
    const props = renderModal();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close import modal' }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(2));
  });

  it('reads a picked screenshot and credits the profile', async () => {
    const shot: SocialExtractResult = {
      platform: 'instagram',
      attribution: { sourceUrl: 'https://www.instagram.com/ana/', author: 'ana' },
      candidates: [result.candidates[0]],
    };
    extractFromScreenshot.mockResolvedValue(shot);
    renderModal();
    await userEvent.click(screen.getByRole('button', { name: /Screenshot/ }));
    const file = new File(['x'], 'shot.png', { type: 'image/png' });
    await userEvent.upload(screen.getByTestId('screenshot-input'), file);
    expect(extractFromScreenshot).toHaveBeenCalledWith(file);
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(screen.getByText('Instagram')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View their profile/ })).toHaveAttribute('href', 'https://www.instagram.com/ana/');
  });

  it('offers a screenshot when a link has no places or fails', async () => {
    extractFromUrl.mockResolvedValue({ ...result, candidates: [] });
    renderModal();
    await submitUrl();
    expect(await screen.findByText('No specific places found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Screenshot/ })).toBeInTheDocument();
  });

  it('starts on a link that was shared to nook', async () => {
    extractFromUrl.mockResolvedValue(result);
    renderModal(true, URL_IN);
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(extractFromUrl).toHaveBeenCalledWith(URL_IN);
  });

  it('reads a screenshot that was shared to nook', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    takeSharedImage.mockResolvedValue(blob);
    extractFromScreenshot.mockResolvedValue(result);
    renderModal(true, 'screenshot');
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(extractFromScreenshot).toHaveBeenCalledWith(blob);
  });

  it('says so when the shared image is gone', async () => {
    takeSharedImage.mockResolvedValue(null);
    renderModal(true, 'screenshot');
    expect(await screen.findByText(/shared image didn't come through/)).toBeInTheDocument();
  });
});

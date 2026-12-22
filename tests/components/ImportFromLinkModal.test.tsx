// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SocialAttribution, SocialCandidate, SocialExtractResult } from '../../src/features/import/socialImportApi';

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
import { toSavedPlaceInput } from '../../src/features/import/importedPlaces';
import { PublishRejectedError } from '../../src/features/savedPlaces/publishPlaces';
import { makeSavedPlace } from './fixtures';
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

const publishPlace = vi.fn();
vi.mock('../../src/features/savedPlaces/publishPlaces', async (orig) => ({
  ...(await orig<typeof import('../../src/features/savedPlaces/publishPlaces')>()),
  publishPlace: (...a: unknown[]) => publishPlace(...a),
}));

/** What the parent returns once the ticked places are on My Map. */
const saveAll = async (candidates: SocialCandidate[], attribution: SocialAttribution, platform: string) =>
  candidates.map((c) => makeSavedPlace({ ...toSavedPlaceInput(c, attribution, platform), id: c.name }));

function renderModal(initialRequest: string | null = null) {
  const props = {
    onClose: vi.fn(),
    onSave: vi.fn(saveAll),
    onPublished: vi.fn(),
    onShowMyMap: vi.fn(),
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
    publishPlace.mockReset().mockResolvedValue('pin-9');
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

  it('saves every ticked place at once, without publishing', async () => {
    extractFromUrl.mockResolvedValue(result);
    const props = renderModal();
    await submitUrl();
    expect(await screen.findByRole('checkbox', { name: 'Alfama' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save to My Map' }));
    expect(props.onSave).toHaveBeenCalledWith(result.candidates, result.attribution, 'tiktok');
    expect(await screen.findByText('2 places are saved to My Map')).toBeInTheDocument();
    expect(publishPlace).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'See on My Map' }));
    expect(props.onShowMyMap).toHaveBeenCalled();
  });

  it('leaves out unticked places and starts with "City only" ones unticked', async () => {
    extractFromUrl.mockResolvedValue({
      ...result,
      candidates: [...result.candidates, { ...result.candidates[0], name: 'Lisbon', confidence: 'low' }],
    });
    const props = renderModal();
    await submitUrl();
    expect(await screen.findByRole('checkbox', { name: 'Lisbon' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Alfama' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save to My Map' }));
    expect(props.onSave).toHaveBeenCalledWith([result.candidates[0]], result.attribution, 'tiktok');
  });

  it('saves, lets the user edit, and publishes everything with one button', async () => {
    extractFromUrl.mockResolvedValue(result);
    const props = renderModal();
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: 'Save and make public' }));
    const alfama = within(await screen.findByRole('group', { name: 'Alfama' }));
    const why = alfama.getByRole('textbox', { name: 'Why go?' });
    expect(why).toHaveValue('wander the alleys');
    await userEvent.clear(why);
    await userEvent.type(why, 'Go at dusk');
    await userEvent.click(screen.getByRole('button', { name: 'Publish 2 pins' }));

    expect(await screen.findByText(/find them on the public map too/)).toBeInTheDocument();
    expect(publishPlace).toHaveBeenCalledTimes(2);
    expect(publishPlace.mock.calls[1][1]).toMatchObject({ title: 'Alfama', description: 'Go at dusk', category: 'sight' });
    expect(props.onPublished).toHaveBeenCalledWith('Alfama', 'pin-9');
  });

  it('keeps only the failed place in the list, so a retry cannot publish twice', async () => {
    extractFromUrl.mockResolvedValue(result);
    publishPlace.mockResolvedValueOnce('pin-1').mockRejectedValueOnce(new PublishRejectedError('Please revise.'));
    renderModal();
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: 'Save and make public' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Publish 2 pins' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please revise.');
    expect(screen.queryByRole('group', { name: 'Pastéis de Belém' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish pin' }));
    expect(await screen.findByText(/find them on the public map too/)).toBeInTheDocument();
    expect(publishPlace.mock.calls.map((c) => c[0].title)).toEqual(['Pastéis de Belém', 'Alfama', 'Alfama']);
  });

  it('says so when saving fails, and keeps the results', async () => {
    extractFromUrl.mockResolvedValue(result);
    const props = renderModal();
    props.onSave.mockRejectedValueOnce(new Error('offline'));
    await submitUrl();
    await userEvent.click(await screen.findByRole('button', { name: 'Save and make public' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save");
    expect(screen.getByRole('checkbox', { name: 'Alfama' })).toBeChecked();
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
    renderModal(URL_IN);
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(extractFromUrl).toHaveBeenCalledWith(URL_IN);
  });

  it('reads a screenshot that was shared to nook', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    takeSharedImage.mockResolvedValue(blob);
    extractFromScreenshot.mockResolvedValue(result);
    renderModal('screenshot');
    expect(await screen.findByText(/Pastéis de Belém/)).toBeInTheDocument();
    expect(extractFromScreenshot).toHaveBeenCalledWith(blob);
  });

  it('says so when the shared image is gone', async () => {
    takeSharedImage.mockResolvedValue(null);
    renderModal('screenshot');
    expect(await screen.findByText(/shared image didn't come through/)).toBeInTheDocument();
  });
});

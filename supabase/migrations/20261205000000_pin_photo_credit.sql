-- Photo credit line for pins (content review item 5).
--
-- Seed pins use Wikimedia Commons photos whose licences require attribution.
-- Until now the credit was stored as the pin's last tip ("Photo: <author>,
-- <licence>, via Wikimedia Commons"). It now has its own column, shown as a
-- small line under the photo in the pin popup.

alter table public.pins
  add column if not exists photo_credit text
  constraint pins_photo_credit_length check (char_length(photo_credit) <= 300);

comment on column public.pins.photo_credit is
  'Attribution for the pin photo(s), e.g. "Jane Doe, CC BY-SA 4.0, via Wikimedia Commons". Shown under the photo.';

-- Move the credit out of the tips of the seed pins (authors 5eed0000-...).
-- Only a last tip that starts with "Photo: " is moved; other pins are untouched.
update public.pins
set photo_credit = substr(tips[array_length(tips, 1)], length('Photo: ') + 1),
    tips = tips[1:array_length(tips, 1) - 1]
where created_by::text like '5eed0000-%'
  and array_length(tips, 1) > 0
  and tips[array_length(tips, 1)] like 'Photo: %'
  and photo_credit is null;

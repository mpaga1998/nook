import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { fetchPopularNear, type FeedPin } from "../feed/feedApi";
import { pinMapPath } from "../../lib/navigation";
import { imgThumbnail } from "../../lib/imageTransforms";
import { categoryEmoji } from "../pins/categories";

/**
 * Home: a row of the most saved pins near the user's saved places (or
 * anywhere), so the first screen shows what nook is made of. Hidden while
 * loading or when there is nothing to show.
 */
export function PopularStrip() {
  const navigate = useNavigate();
  const [pins, setPins] = useState<FeedPin[]>([]);
  const [nearby, setNearby] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPopularNear()
      .then((res) => {
        if (cancelled) return;
        setPins(res.pins);
        setNearby(res.nearby);
      })
      .catch(() => { /* the strip is optional: stay hidden */ });
    return () => { cancelled = true; };
  }, []);

  if (pins.length === 0) return null;
  const heading = nearby ? "Popular near you" : "Popular on nook";

  return (
    <section aria-label={heading} className="w-full max-w-[375px]">
      <h2 className="m-0 mb-2 px-1 text-[13px] font-semibold text-dusk">{heading}</h2>
      <ul className="m-0 p-0 list-none flex gap-2.5 overflow-x-auto pb-1 snap-x">
        {pins.map((pin) => (
          <li key={pin.id} className="snap-start shrink-0">
            <button
              type="button"
              onClick={() => navigate(pinMapPath(pin.id))}
              className="w-[150px] p-0 flex flex-col text-left rounded-xl bg-white border border-dusk/10 overflow-hidden cursor-pointer active:scale-[0.98] transition-transform"
            >
              {pin.imageUrls[0] ? (
                <img
                  src={imgThumbnail(pin.imageUrls[0]) ?? undefined}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="block w-full h-[64px] object-cover bg-dusk/5"
                />
              ) : (
                <span aria-hidden="true" className="flex w-full h-[64px] items-center justify-center bg-brand/10 text-2xl">
                  {categoryEmoji(pin.category)}
                </span>
              )}
              <span className="block w-full box-border px-2 py-1.5 text-[12px] font-semibold text-dusk truncate">
                {pin.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

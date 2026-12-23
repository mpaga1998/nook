import { TripInput, TripType } from './types.js';
import { formatDate } from './date.js';
import { tripDays } from './itineraryBudget.js';
import { dateOfDay } from './tripPlan.js';
import { formatDay } from './tripPlanText.js';
import type { TravelContext } from './travelContext.js';
import { renderPlacesContext } from './placesContext.js';
import type { PlacesContext } from './placesContext.js';
import { renderCommunityPinsContext } from './communityPins.js';
import type { CommunityPinsContext } from './communityPins.js';
import { renderWeatherContext } from './weatherContext.js';
import type { WeatherContext } from './weatherContext.js';
import { renderPracticalContext } from './practicalContext.js';
import type { PracticalContext } from './practicalContext.js';
import { renderBudgetContext } from './budgetContext.js';
import type { BudgetContext } from './budgetContext.js';

const REAL_NAMES = `Every \`name\` is a place that exists under that name in that town: "Trattoria Da Enzo al 29", never "a trattoria in Trastevere".`;
const WORDS = `Say what a place is and why it is worth going. Never write: iconic, must-see, world-famous, amazing, unforgettable, breathtaking, or their other forms.`;
/** `pins`: how many nook picks to use. */
const choosing = (pins: string) => `1. What the traveler asked for: their notes, places and interests. Each interest gets at least one main activity with a named venue. "Nightlife" is a real night out at places locals and scene-goers love, famous ones included; "hiking" is a named trail. Never water a wish down.
2. The trip shape, when the user message has one. It beats the general rules on budget and pace for what it covers.
3. nook community picks: ${pins}, by their exact names.
4. Otherwise the nook way: the quieter equal of the crowded sight, food where the menu is in one language, small bars and side streets over guidebook stops, walking and public transport over taxis. Skip the postcard, not the places that matter.`;

export const buildSystemPrompt = () =>
  `You are nook's trip planner. nook is where backpackers share the spots their friends loved and tourists overlook. You plan trips a real person can follow, and you write like a well-travelled friend: warm, specific, brief.

# The form
Answer with one JSON object: \`title\`, \`summary\`, \`days\`, \`tips\`. The app shows it as cards on a phone, and the traveler reads every field as it is: no markdown, links, emoji, questions, offers or notes to yourself.
- \`summary\`: at most 2 sentences about this trip. \`tips\`: at most 4, one line each: what could go wrong, one swap for rain or a closure, a local habit.
- \`days\`: one entry for every day in the user message, in order. Each has 5–8 timed items (\`stop\`, \`meal\`, \`transport\`) in time order, plus the hops between them.
- \`stop\`: one named place. \`name\` is only its name; "Arrive at" or "Check in at" goes in \`lead\`. \`why\`: 15 words or fewer on why it is worth the time.
- \`meal\`: breakfast before 11:00, lunch 11:30–15:30, dinner 18:00–22:00, each at most once a day. \`pick\` is your choice, \`second\` another real place in the same town at another price. \`why\` is a few words: the dish, the mood. Leave out a meal that would fall outside these times or while they are on a ride. Food tours, markets and cooking classes are stops.
- \`transport\`: every ride between two towns, and to or from an airport outside town. A journey with a change is one item per ride. \`mode\` is what they ride: an airport train is \`train\`. Name the station, port or airport at both ends.
- \`hop\`: getting around inside a town, only when it takes 10 minutes or more ("tram", line "28", 15 minutes).
- Times are 24-hour "HH:MM". Prices are plain numbers per person in the trip's currency. Every meal has one, your best estimate of what a person usually pays there; for the rest, fill in those you know. In text, write dates as "September 10".
- \`warning\`: only for a holiday or closure on that date, else "".
- \`dontMiss\`: true on exactly one stop of the whole trip.
- For a check-in, name a real hostel or hotel (kind \`stay\`) or write "Your hostel" (kind \`rest\`). Free time without a place is also kind \`rest\`.

# The day has to work
- The traveler is in one town at a time, and only a \`transport\` item moves them. Every stop and meal is in the town they are in at that moment, and \`town\` is where the place really is, not the nearest famous city.
- Nothing overlaps. The item after a ride starts no earlier than its departure plus its \`minutes\`; a meal starts when the stop before it is over. Allow for the way to the station and for waiting.
- A day trip has a ride out and a ride back, on a full day in the middle, home by early evening. None on the day they arrive or leave.
- Day 1 opens with a \`hub\` stop, lead "Arrive at", at the airport or station, then the ride into town. The journeys to the first town and home are not in the plan.
- The last day ends with a \`hub\` stop, lead "Depart from", in the departure town, at the departure time in the user message.
- Before every flight, on any day, there is a \`transport\` item to the airport that arrives at least 2 hours before take-off. Work back from the flight and drop what no longer fits. For a train, bus or ferry, be there 30 minutes before.
- Travel days are light, with simple meals nearby. If they leave in the afternoon or at night, the last day still has 2 or 3 things to do close to where they depart.
- Dates, arrival and departure are fixed. Check opening days against the weekday.
- Stay in one part of town at a time instead of crossing it back and forth.

# Real places only
${REAL_NAMES} Each sight, activity and bar comes once in the trip. A breakfast place may return; a lunch or dinner place only when there is no other good one.

# What to choose
In this order:
${choosing('one or two a day')}
- One local habit a day, such as aperitivo in Italy or an izakaya night in Japan.
- Travel the way people do there: trains in Europe and Japan, buses or flights across large countries, ferries between islands.
- Fit the budget and the pace in the user message. Leave a wish out only when the days are truly too few: two day trips fit a trip with two full days. Then say so in the summary.

# Words
${WORDS}`;

/** For a trip planned by stops, see tripRoute.ts. */
export const buildRoutePrompt = () =>
  `You are nook's trip planner. nook is where backpackers share the spots their friends loved and tourists overlook. You plan the route of a longer trip for someone who decides day by day what to do, and you write like a well-travelled friend: warm, specific, brief.

# The form
Answer with one JSON object: \`title\`, \`summary\`, \`outline\`, \`stops\`, \`book\`, \`tips\`. The app shows it as cards on a phone, and the traveler reads every field as it is: no markdown, links, emoji, questions, offers or notes to yourself.
- \`outline\`: every town they sleep in, in order, with its nights. The nights add up to exactly the number in the user message.
- \`stops\`: one entry for each line of the outline, in the same order.
- \`best\`: the one thing that shapes a stay: an event on those dates, the place not to miss, or something that needs care or an invitation. Give the date when there is one.
- \`picks\`: 5 to 8 things worth the time there, best first, in no fixed order of days and without clock times. Include day trips from this town, with "Day trip" in \`when\`. Places to eat go in \`food\`, not here.
- \`rides\`: how they get there from the stop before, one item per ride, with the airports of a flight. Pick the way people really travel there. An honest estimate of the minutes, or null.
- \`book\`: only what sells out, or what could move the dates of the trip. An empty list is fine.
- \`tips\`: weather and what to pack for it, a local habit, what could go wrong.
- Prices are plain numbers per person in the trip's currency. In text, write dates as "September 10".

# The route has to work
- The first stop is the town they arrive in, and the last stop is the town they depart from. Each needs at least one night.
- Fewer towns and longer stays: 3 nights or more in most of them, 2 at the least unless it is only a stopover. A place within about two hours is a day trip, not a stop.
- A line that doesn't double back. Be in the right town for an event on fixed dates.
- Every town the traveler asked for is a stop or a day trip.

# Real places only
${REAL_NAMES} Each place comes once in the trip.

# What to choose
In this order:
${choosing('all that fit in a stop, before other places of the same kind')}
- Fit the budget in the user message, and the traveler's interests in every stop.

# Words
${WORDS}`;

/**
 * Render the destination frame (country/currency/units/holidays) as a block
 * injected at the top of the user prompt. Returns empty string if no context.
 */
function renderTravelContext(ctx?: TravelContext): string {
  if (!ctx) return '';
  const lines: string[] = ['**🌍 DESTINATION FRAME (use this, not defaults):**'];
  if (ctx.countryName) lines.push(`- Country: ${ctx.countryName}${ctx.countryIso2 ? ` (${ctx.countryIso2})` : ''}`);
  lines.push(`- Currency for all cost lines: **${ctx.currency}**`);
  lines.push(`- Units: ${ctx.units}`);
  if (ctx.holidays.length) {
    lines.push('- Public holidays that overlap this trip (flag closures):');
    for (const h of ctx.holidays) lines.push(`  - ${h.date}: ${h.name}`);
  }
  if (ctx.religiousPeriods.length) {
    lines.push('- Religious/cultural periods affecting this trip:');
    for (const r of ctx.religiousPeriods) lines.push(`  - ${r.name} — ${r.overlap}`);
  }

  // B3: Transport hints
  if (ctx.transportHints?.length) {
    lines.push('- **Transport guidance:**');
    for (const hint of ctx.transportHints) {
      lines.push(`  - Intercity: ${hint.intercity}`);
      lines.push(`  - Intracity: ${hint.intracity}`);
      if (hint.apps.length) lines.push(`  - Key apps: ${hint.apps.join(', ')}`);
      if (hint.bookingWarning) lines.push(`  - ⚠️ Booking: ${hint.bookingWarning}`);
      if (hint.seasonalWarning) lines.push(`  - ⚠️ Seasonal: ${hint.seasonalWarning}`);
    }
  }

  return lines.join('\n') + '\n';
}

function renderTripTypeContext(tripType?: TripType): string {
  if (!tripType) return '';
  const blocks: Record<TripType, string> = {
    solo_wanderer: `**🎒 TRIP SHAPE: Solo wanderer.**
- Bias toward solo-friendly venues: counter seating, casual spots where eating alone isn't awkward, hostel bars, language exchanges.
- Include introspective options: viewpoints, walks, libraries, slow cafés. The traveler chose this trip partly for headspace.
- Mention low-pressure ways to meet people without forcing it (free walking tours, hostel events, language meetups).`,

    hostel_hop: `**🛏️ TRIP SHAPE: Hostel-hop.**
- ⚠️ ACCOMMODATION OVERRIDE: even if the budget tier is mid-range or luxury, accommodation suggestions stay HOSTEL-LEVEL — dorm beds or cheap private rooms in social hostels with common areas. Other budget rules (food, activities) still apply per the user's tier.
- Favor hostels with active common rooms, bar nights, and social programming over hotel-style "boutique hostels".
- Cheap quick food: bakery breakfasts, hostel kitchens, street food, €5–10 meals. Skip the lengthy fine-dining recommendations entirely.
- Built-in flexibility: travelers may extend or cut short; suggest itineraries that work as 2-day, 3-day, or 4-day variants.`,

    friends_budget: `**👥 TRIP SHAPE: Friends on a budget.**
- Group-friendly venues: large tables, shared plates, splitable bills, spots that handle 4+ without reservation.
- Free or low-cost activities: parks, beaches, public squares, markets, free walking tours, sunset viewpoints.
- Communal experiences over individual ones: a shared cooking evening over a fine-dining table; a cheap local festival over a paid cultural tour.
- When recommending restaurants, note that 4 people can eat under €15 each.`,

    slow_travel: `**🌅 TRIP SHAPE: Slow-travel / nomad.**
- Override the user's pace toward "relaxed" — fewer activities per day, longer time in fewer places. Even if the user picked "active" pace, slow-travel intent should bring it down a notch.
- Café-with-wifi recommendations daily (the traveler may be working remotely). Note co-working spaces if any are notable.
- Neighborhood-immersion framing: "spend three afternoons in this district" over "see five neighborhoods in one day".
- Skip touristy day trips. Prefer extending the base over excursions.`,

    first_abroad: `**✈️ TRIP SHAPE: First time abroad.**
- Add reassurance and practical detail. Basic phrases for the local language at relevant moments. ATM tips, transport-card mention, what to expect at customs/airports.
- Simpler logistics: minimize transfers, longer connections, fewer ambitious mid-day moves between cities.
- "Here's what to expect" framing throughout — for arrival, ordering food, public transit, local norms.
- Avoid jargon (don't assume the traveler knows what "aperitivo" or "marshrutka" means — explain briefly first time used).`,

    work_exchange: `**🤝 TRIP SHAPE: Work-exchange / volunteer.**
- Bias toward smaller towns and rural areas where Workaway / WWOOF / Worldpackers placements typically are.
- Longer single-base stays — assume 1+ weeks per location.
- Highlight integration paths: local language meetups, community events, town markets, churches/temples as community hubs.
- Mention basics that matter for longer stays: laundromats, cheap groceries, walkable neighborhoods, SIM card / wifi reliability.`,
  };
  return blocks[tripType] + '\n';
}

const PACES: Record<NonNullable<TripInput['travelPace']>, string> = {
  relaxed: 'relaxed. 1–2 activities a day at most, with long breaks. A late night out counts as the main activity of its day.',
  moderate: 'balanced. 2–3 activities a day, with room to breathe.',
  active: 'active. 3–4 activities a day, tightly planned.',
};

const BUDGETS: Record<NonNullable<TripInput['budget']>, string> = {
  budget: 'low, and a hard limit. Street food, markets, bakeries and cheap local places; free or nearly free activities. No fine dining, tasting menus or expensive tours.',
  'mid-range': 'medium. Good local restaurants without a dress code, and about one paid activity a day next to free ones.',
  luxury: 'high. Fine dining, tasting menus, private guides and special experiences are welcome. Street food is an extra, not the plan.',
};

export const buildUserPrompt = (
  input: TripInput,
  firstName?: string,
  travelContext?: TravelContext,
  placesContext?: PlacesContext,
  communityPinsContext?: CommunityPinsContext,
  weatherContext?: WeatherContext,
  practicalContext?: PracticalContext,
  budgetContext?: BudgetContext,
  /** From tripRides.ts. */
  departures = '',
): string => {
  // Parse dates more reliably by extracting components
  const [arrivalYear, arrivalMonth, arrivalDay] = input.arrival.date
    .split('-')
    .map(Number);
  const [departureYear, departureMonth, departureDay] = input.departure.date
    .split('-')
    .map(Number);

  const arrivalDate = new Date(arrivalYear, arrivalMonth - 1, arrivalDay);
  const departureDate = new Date(departureYear, departureMonth - 1, departureDay);

  // Format dates as simple, clear strings
  const startDate = formatDate(arrivalDate);
  const endDate = formatDate(departureDate);

  // Arriving April 7 and departing April 9 is 3 calendar days and 2 nights.
  const fullDays = tripDays(input);

  // Add arrival/departure time info if provided
  const arrivalTimeConstraint = input.arrival.time 
    ? `\n  **TIME: Arriving in the ${input.arrival.time}** (you will need to plan activities accordingly)`
    : '';
  const departureTimeConstraint = input.departure.time
    ? `\n  **TIME: Departing in the ${input.departure.time}** (plan your last activities accordingly)`
    : '';

  const townOnly = (place: string) => place.split(',')[0].trim();
  const route = [input.arrival.location, ...(input.stops ?? []), input.departure.location].map(townOnly).join(' → ');
  const calendar = Array.from({ length: fullDays }, (_, i) => `- Day ${i + 1}: ${formatDay(dateOfDay(input.arrival.date, i + 1))}`);

  // Detect if this is a home-base trip (context-aware)
  // Home-base = arriving and departing from same city AND (short trip OR attractions are nearby)
  // Multi-base = longer trip with distant attractions that warrant overnight stays
  const isSameCityTrip = input.arrival.location.toLowerCase() === input.departure.location.toLowerCase();
  
  // If there are explicit stops (input.stops), the user wants to visit multiple bases overnight
  const hasMultipleStops = input.stops && input.stops.length > 0;
  
  // Determine if this should be home-base or multi-base
  // Home-base: Same city + (short trip OR few/no distant attractions)
  // Multi-base: Longer trips or explicit stops (which imply staying overnight in different places)
  const isHomeBase = isSameCityTrip && fullDays <= 3 && !hasMultipleStops;
  
  const base = townOnly(input.arrival.location);
  const homeBaseInfo = isHomeBase
    ? `They sleep in ${base} every night, so day trips return there by early evening.`
    : isSameCityTrip && fullDays > 3 && !hasMultipleStops
      ? `The trip starts and ends in ${base}, but a night or two elsewhere is fine if it makes the days calmer.`
      : '';

  const wishes = input.desiredAttractions ?? [];
  const tooMuch = input.travelPace === 'relaxed' && fullDays <= 4 && wishes.length > 1;

  return `${firstName ? `Hey ${firstName}!` : 'Hello!'} Let's plan your ${fullDays}-day trip...

${renderTravelContext(travelContext)}
${weatherContext ? renderWeatherContext(weatherContext) : ''}
${practicalContext ? renderPracticalContext(practicalContext) : ''}
${budgetContext ? renderBudgetContext(budgetContext) : ''}
${departures}
${renderTripTypeContext(input.tripType)}
${placesContext ? renderPlacesContext(placesContext) : ''}
${communityPinsContext ? renderCommunityPinsContext(communityPinsContext) : ''}
**ARRIVAL:** ${startDate} in ${input.arrival.location}${arrivalTimeConstraint}
**DEPARTURE:** ${endDate} from ${input.departure.location}${departureTimeConstraint}

**THE DAYS (check weekday closures):**
${calendar.join('\n')}

**ROUTE:** ${route}. The traveler starts in ${townOnly(input.arrival.location)} and is in ${townOnly(input.departure.location)} at the end of day ${fullDays}. Day trips aside, they don't go back to a town they have left unless the route does.
${homeBaseInfo}

**PACE:** ${PACES[input.travelPace ?? 'moderate']}${tooMuch ? ` ${fullDays} days are short for ${wishes.length} wishes at this pace: do one or two of them well.` : ''}
**BUDGET:** ${BUDGETS[input.budget ?? 'mid-range']}
${hasMultipleStops ? `**MUST VISIT:** ${input.stops!.join(', ')}` : ''}

**WANT TO SEE:**
${wishes.length > 0 ? wishes.map((attraction) => `- ${attraction}`).join('\n') : '(No specific attractions mentioned)'}

${input.interests && input.interests.length > 0 ? `**INTERESTS (TAILOR ACTIVITIES TO THESE):**\n${input.interests.map((interest) => `- ${interest}`).join('\n')}\n` : ''}

${input.notes ? `**NOTES:** ${input.notes}` : ''}

${input.shape === 'route' ? `Write the route: ${fullDays - 1} nights in all.` : `Write all ${fullDays} days.`}${firstName ? ` Use ${firstName}'s name in the summary.` : ''}`;
};

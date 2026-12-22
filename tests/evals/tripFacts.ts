/**
 * 20 trips and what is true about them, for `npm run eval:facts`.
 *
 * Leg times are minutes from station to station (in the air, for flights): the
 * fastest and the slowest normal service. Most were checked against Rome2Rio on
 * 2026-12-22 and rounded outwards, so only a clearly wrong time counts. A mode
 * that isn't listed has no useful service on that leg.
 */
import type { TripInput } from '../../api/lib/types.js';

export type Mode = 'train' | 'bus' | 'ferry' | 'fly';

export interface Leg {
  between: [string, string];
  modes: Partial<Record<Mode, [min: number, max: number]>>;
  /** Every direct departure of a mode, from the first town to the second and back. */
  departures?: { mode: Mode; out: string[]; back: string[]; source: string };
}

export interface Closure {
  place: RegExp;
  /** Days of the week it is closed, 0 = Sunday. */
  weekdays?: number[];
  /** Closed up to and including this date. */
  until?: string;
  source: string;
}

export interface TripCase {
  id: string;
  input: TripInput;
}

const trip = (
  id: string,
  [from, start, startTime]: [string, string, TripInput['arrival']['time']],
  [to, end, endTime]: [string, string, TripInput['arrival']['time']],
  rest: Omit<TripInput, 'arrival' | 'departure'>,
): TripCase => ({
  id,
  input: {
    arrival: { location: from, date: start, time: startTime },
    departure: { location: to, date: end, time: endTime },
    budget: 'budget',
    travelPace: 'moderate',
    ...rest,
  },
});

export const TRIPS: TripCase[] = [
  trip('berlin-krakow', ['Berlin, Germany', '2027-04-16', 'morning'], ['Krakow, Poland', '2027-04-21', 'afternoon'],
    { tripType: 'solo_wanderer', interests: ['History', 'Food', 'Nightlife'] }),
  trip('lisbon-seville-porto', ['Lisbon, Portugal', '2027-05-03', 'morning'], ['Porto, Portugal', '2027-05-12', 'afternoon'],
    { stops: ['Lagos, Portugal', 'Seville, Spain'], interests: ['Food', 'Beach', 'Views'] }),
  trip('milan-como-bergamo', ['Milan, Italy', '2027-04-23', 'afternoon'], ['Milan, Italy', '2027-04-26', 'night'],
    { desiredAttractions: ['Lake Como', 'Bergamo'], budget: 'mid-range', interests: ['Food', 'Nature'] }),
  trip('split-islands-dubrovnik', ['Split, Croatia', '2027-06-10', 'afternoon'], ['Dubrovnik, Croatia', '2027-06-16', 'morning'],
    { stops: ['Hvar, Croatia', 'Korčula, Croatia'], interests: ['Beach', 'Nature'] }),
  trip('hanoi-hoian-saigon', ['Hanoi, Vietnam', '2027-03-04', 'morning'], ['Ho Chi Minh City, Vietnam', '2027-03-12', 'afternoon'],
    { stops: ['Hoi An, Vietnam'], interests: ['Food', 'History'] }),
  trip('sofia-weekend', ['Sofia, Bulgaria', '2027-03-19', 'night'], ['Sofia, Bulgaria', '2027-03-22', 'morning'],
    { desiredAttractions: ['Rila Monastery'] }),
  trip('rome-florence-venice', ['Rome, Italy', '2027-04-10', 'morning'], ['Venice, Italy', '2027-04-17', 'afternoon'],
    { stops: ['Florence, Italy'], interests: ['Art', 'History', 'Food'] }),
  trip('paris-amsterdam', ['Paris, France', '2027-05-09', 'morning'], ['Amsterdam, Netherlands', '2027-05-14', 'afternoon'],
    { budget: 'mid-range', interests: ['Art', 'Food'] }),
  trip('vienna-bratislava-budapest', ['Vienna, Austria', '2027-09-03', 'morning'], ['Budapest, Hungary', '2027-09-09', 'night'],
    { stops: ['Bratislava, Slovakia'], interests: ['History', 'Nightlife'] }),
  trip('belgrade-novi-sad-sarajevo', ['Belgrade, Serbia', '2027-06-04', 'afternoon'], ['Sarajevo, Bosnia and Herzegovina', '2027-06-10', 'morning'],
    { stops: ['Novi Sad, Serbia'], interests: ['History', 'Food', 'Nightlife'] }),
  trip('helsinki-tallinn', ['Helsinki, Finland', '2027-07-02', 'morning'], ['Tallinn, Estonia', '2027-07-06', 'afternoon'],
    { interests: ['Nature', 'Food'] }),
  trip('madrid-granada-barcelona', ['Madrid, Spain', '2027-10-03', 'afternoon'], ['Barcelona, Spain', '2027-10-10', 'afternoon'],
    { stops: ['Granada, Spain'], interests: ['Art', 'Food', 'Views'] }),
  trip('athens-naxos-santorini', ['Athens, Greece', '2027-06-14', 'morning'], ['Santorini, Greece', '2027-06-21', 'afternoon'],
    { stops: ['Naxos, Greece'], interests: ['Beach', 'History'] }),
  trip('istanbul-goreme', ['Istanbul, Turkey', '2027-05-01', 'afternoon'], ['Göreme, Turkey', '2027-05-07', 'morning'],
    { interests: ['History', 'Food', 'Nature'] }),
  trip('tokyo-kyoto-osaka', ['Tokyo, Japan', '2027-04-02', 'afternoon'], ['Osaka, Japan', '2027-04-10', 'afternoon'],
    { stops: ['Kyoto, Japan'], budget: 'mid-range', interests: ['Food', 'Culture'] }),
  trip('bangkok-chiang-mai', ['Bangkok, Thailand', '2027-01-15', 'morning'], ['Chiang Mai, Thailand', '2027-01-21', 'afternoon'],
    { interests: ['Food', 'Culture', 'Nature'] }),
  trip('nairobi-mombasa', ['Nairobi, Kenya', '2027-08-02', 'morning'], ['Mombasa, Kenya', '2027-08-08', 'afternoon'],
    { interests: ['Wildlife', 'Beach'] }),
  trip('marrakech-fes', ['Marrakech, Morocco', '2027-03-26', 'afternoon'], ['Fes, Morocco', '2027-04-01', 'morning'],
    { interests: ['Food', 'Culture'] }),
  trip('mexico-city-oaxaca-puerto', ['Mexico City, Mexico', '2027-11-12', 'morning'], ['Puerto Escondido, Mexico', '2027-11-20', 'afternoon'],
    { stops: ['Oaxaca, Mexico'], interests: ['Food', 'Beach'] }),
  trip('lima-cusco-machu-picchu', ['Lima, Peru', '2027-05-20', 'afternoon'], ['Cusco, Peru', '2027-05-27', 'afternoon'],
    { desiredAttractions: ['Machu Picchu'], interests: ['History', 'Nature'] }),
];

export const LEGS: Leg[] = [
  {
    between: ['Berlin', 'Krakow'],
    modes: { train: [405, 520], bus: [480, 700], fly: [70, 95] },
    departures: {
      mode: 'train', out: ['08:50', '12:50', '16:50'], back: ['04:18', '07:58', '11:54'],
      source: 'https://www.seat61.com/trains-and-routes/berlin-to-krakow-by-train.htm',
    },
  },
  { between: ['Lisbon', 'Lagos'], modes: { bus: [210, 300], train: [225, 330] } },
  { between: ['Lagos', 'Seville'], modes: { bus: [270, 390], train: [300, 420] } },
  { between: ['Lisbon', 'Seville'], modes: { bus: [345, 480], train: [390, 780], fly: [55, 80] } },
  { between: ['Lisbon', 'Porto'], modes: { train: [165, 215], bus: [180, 240], fly: [45, 65] } },
  { between: ['Seville', 'Porto'], modes: { fly: [60, 90], bus: [540, 900], train: [540, 900] } },
  { between: ['Lagos', 'Porto'], modes: { train: [390, 540], bus: [400, 600] } },
  { between: ['Milan', 'Como'], modes: { train: [35, 75] } },
  { between: ['Milan', 'Bergamo'], modes: { train: [45, 70], bus: [45, 75] } },
  { between: ['Split', 'Hvar'], modes: { ferry: [50, 125] } },
  { between: ['Hvar', 'Korcula'], modes: { ferry: [60, 110] } },
  { between: ['Korcula', 'Dubrovnik'], modes: { ferry: [105, 135], bus: [150, 240] } },
  { between: ['Hanoi', 'Da Nang'], modes: { fly: [75, 95], train: [900, 1140], bus: [750, 1080] } },
  { between: ['Hanoi', 'Hoi An'], modes: { fly: [75, 95], train: [900, 1140], bus: [800, 1140] } },
  { between: ['Da Nang', 'Ho Chi Minh City'], modes: { fly: [75, 100], train: [1000, 1300], bus: [1080, 1500] } },
  { between: ['Hoi An', 'Ho Chi Minh City'], modes: { fly: [75, 100], train: [1000, 1300], bus: [1080, 1500] } },
  { between: ['Rome', 'Florence'], modes: { train: [90, 240], bus: [180, 270] } },
  { between: ['Florence', 'Venice'], modes: { train: [120, 260], bus: [230, 330] } },
  { between: ['Rome', 'Venice'], modes: { train: [225, 420], bus: [420, 600], fly: [60, 75] } },
  { between: ['Paris', 'Amsterdam'], modes: { train: [195, 260], bus: [420, 600], fly: [70, 90] } },
  { between: ['Vienna', 'Bratislava'], modes: { train: [45, 80], bus: [55, 100], ferry: [75, 100] } },
  { between: ['Bratislava', 'Budapest'], modes: { train: [135, 170], bus: [140, 200] } },
  { between: ['Vienna', 'Budapest'], modes: { train: [135, 180], bus: [165, 240], fly: [40, 60] } },
  { between: ['Belgrade', 'Novi Sad'], modes: { train: [35, 65], bus: [70, 110] } },
  { between: ['Belgrade', 'Sarajevo'], modes: { bus: [390, 540], fly: [45, 70] } },
  { between: ['Helsinki', 'Tallinn'], modes: { ferry: [105, 215], bus: [120, 260], fly: [30, 45] } },
  { between: ['Madrid', 'Granada'], modes: { train: [195, 260], bus: [270, 345], fly: [60, 75] } },
  { between: ['Granada', 'Barcelona'], modes: { fly: [80, 100], train: [370, 500], bus: [720, 960] } },
  { between: ['Madrid', 'Barcelona'], modes: { train: [150, 210], bus: [420, 540], fly: [70, 90] } },
  { between: ['Athens', 'Naxos'], modes: { ferry: [195, 390], fly: [35, 55] } },
  { between: ['Naxos', 'Santorini'], modes: { ferry: [75, 180] } },
  { between: ['Athens', 'Santorini'], modes: { ferry: [270, 540], fly: [40, 60] } },
  { between: ['Istanbul', 'Goreme'], modes: { fly: [75, 95], bus: [600, 780], train: [600, 900] } },
  { between: ['Tokyo', 'Kyoto'], modes: { train: [130, 235], bus: [420, 600] } },
  { between: ['Kyoto', 'Osaka'], modes: { train: [12, 65], bus: [55, 100] } },
  { between: ['Bangkok', 'Chiang Mai'], modes: { fly: [65, 90], train: [630, 900], bus: [540, 720] } },
  {
    between: ['Nairobi', 'Mombasa'],
    modes: { train: [300, 380], bus: [450, 660], fly: [45, 75] },
    departures: {
      mode: 'train', out: ['08:00', '15:00', '22:00'], back: ['08:00', '15:00', '22:00'],
      source: 'https://www.seat61.com/kenya.htm',
    },
  },
  { between: ['Marrakech', 'Fes'], modes: { train: [390, 480], bus: [450, 600], fly: [50, 75] } },
  { between: ['Mexico City', 'Oaxaca'], modes: { bus: [390, 480], fly: [55, 85] } },
  { between: ['Oaxaca', 'Puerto Escondido'], modes: { bus: [150, 240], fly: [35, 60] } },
  { between: ['Lima', 'Cusco'], modes: { fly: [75, 95], bus: [900, 1500] } },
  { between: ['Cusco', 'Machu Picchu'], modes: { train: [195, 280], bus: [195, 420] } },
];

export const CLOSURES: Closure[] = [
  // Open on the last Sunday of the month, which none of the trips meets.
  { place: /vatican museums|musei vaticani|sistine/i, weekdays: [0], source: 'https://www.museivaticani.va/content/museivaticani-mobile/en/info/orari-musei-vaticani.html' },
  { place: /uffizi|galleria dell.accademia|accademia gallery|bargello|(palazzo pitti|pitti palace)/i, weekdays: [1], source: 'https://www.european-traveler.com/italy/florence-new-opening-hours-of-top-sights-museums-and-churches/' },
  { place: /\blouvre\b/i, weekdays: [2], source: 'https://www.louvre.fr/en/visit/hours-admission' },
  { place: /reina sof[ií]a/i, weekdays: [2], source: 'https://museoreinasofia.es/en/visit/opening-times/' },
  { place: /topkap[ıi]/i, weekdays: [2], source: 'https://istanbul-tourist-information.com/opening-hours-in-istanbul/' },
  { place: /dolmabah[cç]e/i, weekdays: [1], source: 'https://istanbul-tourist-information.com/opening-hours-in-istanbul/' },
  { place: /grand bazaar|kapal[ıi] ?[cç]ar[sş][ıi]/i, weekdays: [0], source: 'https://istanbul-tourist-information.com/opening-hours-in-istanbul/' },
  { place: /h[oồ] ch[ií] minh('s)? mausoleum/i, weekdays: [1, 5], source: 'https://www.vietnamtourism.com/en/ho-chi-minh-mausoleum-opening-hours-free-entry-and-the-dress-code' },
  { place: /last supper|cenacolo/i, weekdays: [1], source: 'https://cenacolovinciano.org/en/info/' },
  { place: /pergamon ?museum/i, until: '2027-06-03', source: 'https://www.visitberlin.de/en/pergamon-museum' },
];

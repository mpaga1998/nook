export type TripType =
  | 'solo_wanderer'
  | 'hostel_hop'
  | 'friends_budget'
  | 'slow_travel'
  | 'first_abroad'
  | 'work_exchange';

export interface TripInput {
  arrival: {
    date: string; // YYYY-MM-DD
    location: string;
    time?: 'morning' | 'afternoon' | 'night'; // Time of arrival
  };
  departure: {
    date: string; // YYYY-MM-DD
    location: string;
    time?: 'morning' | 'afternoon' | 'night'; // Time of departure
  };
  stops?: string[]; // Intermediate stops between arrival and departure
  desiredAttractions?: string[]; // Optional day trips or attractions
  travelPace?: 'relaxed' | 'moderate' | 'active';
  interests?: string[];
  budget?: 'budget' | 'mid-range' | 'luxury';
  notes?: string;
  tripType?: TripType;
  /** A route with stops. Without it, the trip is planned day by day. */
  shape?: 'route';
}

export interface ItineraryResponse {
  success: boolean;
  itinerary: string;
  error?: string;
  warnings?: string[];
  suggestions?: string[];
}

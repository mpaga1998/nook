import { AirplaneTilt, Boat, Bus, Car, Train, type Icon } from '@phosphor-icons/react';
import type { TransportMode } from '../../../api/lib/tripPlan';

export const TRANSPORT_ICONS: Record<TransportMode, Icon> = { train: Train, bus: Bus, flight: AirplaneTilt, ferry: Boat, car: Car };

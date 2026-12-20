import {
  BeerStein,
  Bed,
  Binoculars,
  Camera,
  Coffee,
  ForkKnife,
  MapPin,
  Plant,
  ShoppingBag,
  UmbrellaSimple,
  type IconProps,
} from '@phosphor-icons/react';
import type { ComponentType } from 'react';
import { toPinCategory } from '../../features/pins/categories';

const ICONS: Record<string, ComponentType<IconProps>> = {
  food: ForkKnife,
  cafe: Coffee,
  nightlife: BeerStein,
  sight: Camera,
  viewpoint: Binoculars,
  nature: Plant,
  beach: UmbrellaSimple,
  shop: ShoppingBag,
  stay: Bed,
  other: MapPin,
};

/** Phosphor icon for a pin category (unknown categories read as "other"). */
export function CategoryIcon({ category, ...props }: { category: string | null | undefined } & IconProps) {
  const Icon = ICONS[toPinCategory(category)];
  return <Icon aria-hidden="true" {...props} />;
}

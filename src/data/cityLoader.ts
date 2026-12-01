import type { CityDataset, CityId } from '../types';
import { CURATED_CITIES } from './curatedCities';

export async function loadCityDataset(cityId: CityId): Promise<CityDataset> {
  return CURATED_CITIES[cityId];
}

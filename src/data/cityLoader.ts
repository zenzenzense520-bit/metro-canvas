import type { RegionDataset, RegionId } from '../types';
import { REGION_DATASETS } from './curatedCities';

export async function loadRegionDataset(regionId: RegionId): Promise<RegionDataset> {
  return REGION_DATASETS[regionId];
}

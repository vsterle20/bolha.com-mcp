/**
 * Geographic centres for Bolha's Slovenian regions.
 *
 * Derived by measurement, not guessed: for each region, real listing
 * coordinates were sampled from inside it, and the values below are the centroid
 * of those points with a radius wide enough to contain every sample (plus a
 * margin, so boundary towns are not cut off).
 *
 * Why this exists: Bolha publishes locality paths ONLY for real-estate
 * categories, so `<category>/<region>` 404s for vehicles, computers and phones.
 * Those categories do honour `geo[lat]/[lng]/[radius]`, and 100% of listings
 * expose coordinates, so a centre + radius is an honest way to give every
 * category a working region filter.
 *
 * It is a radius, not an administrative boundary: listings just outside the
 * circle are excluded and nearby towns just inside it are included. Use a
 * locality path when Bolha publishes one, since that is exact.
 *
 * Verified against /avto-oglasi: Koroška yields 55 of 1 904 vehicles (3%), all
 * in Slovenj Gradec, Prevalje and Ravne na Koroškem.
 */
export const REGION_CENTRES: Readonly<Record<string, { lat: number; lng: number; radius: number }>> = {
  'gorenjska': { lat: 46.27851, lng: 14.18751, radius: 42 },
  'goriska': { lat: 45.96133, lng: 13.75669, radius: 42 },
  'jugovzhodna-slovenija': { lat: 45.80416, lng: 15.04009, radius: 41 },
  'koroska': { lat: 46.51697, lng: 15.02914, radius: 34 },
  'obalno-kraska': { lat: 45.64123, lng: 13.80934, radius: 38 },
  'osrednjeslovenska': { lat: 45.99423, lng: 14.51973, radius: 50 },
  'podravska': { lat: 46.5154, lng: 15.74894, radius: 36 },
  'pomurska': { lat: 46.61481, lng: 16.16558, radius: 41 },
  'posavska': { lat: 45.91641, lng: 15.57758, radius: 38 },
  'savinjska': { lat: 46.26333, lng: 15.20555, radius: 43 },
  'zasavska': { lat: 46.13439, lng: 15.09519, radius: 23 },
};

/** Look up a region's centre, returning null when the slug is unknown. */
export function getRegionCentre(
  slug: string,
): { lat: number; lng: number; radius: number } | null {
  return REGION_CENTRES[slug.trim().toLowerCase()] ?? null;
}

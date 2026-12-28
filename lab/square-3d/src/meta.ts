/** What a scene says about itself: kept inside the .glb and beside it as .json. */
export interface Meta {
  name: string;
  lat: number;
  lon: number;
  size: number;
  /** elevation of y = 0, metres above sea level */
  base: number;
  relief: number;
  photo: { date: string; metresPerPixel: number; from: string };
  sun: { azimuth: number; elevation: number; measured: boolean };
  counts: {
    trees: number;
    /** and past its edge, where they carry the woods on */
    outside: number;
    conifers: number;
    buildings: number;
    /** buildings whose height nobody recorded */
    guessed: number;
    roads: number;
    bridges: number;
    triangles: number;
  };
  tallest: number;
  rings: { half: number }[];
  /** waterfalls: where each one lands, metres east and south of the middle, and how far it drops */
  falls: { x: number; z: number; drop: number }[];
  credits: string[];
  seconds: number;
}

export const credits = (o: { landCover: boolean; lidar: string[] }) => [
  'Elevation: USGS 3DEP',
  'Imagery: USDA NAIP (public domain), via Microsoft Planetary Computer and USGS',
  ...(o.lidar.length
    ? [`Buildings, bridges and trees measured by laser: USGS 3DEP lidar (${o.lidar.join(', ')})`]
    : []),
  'Tree heights: Meta and World Resources Institute, canopy height map v2',
  'Roads, water, buildings: © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles',
  'Buildings: FEMA USA Structures',
  o.landCover
    ? 'Conifer or broadleaf: USGS NLCD 2021 land cover'
    : 'Conifer or broadleaf: guessed from the photo, the NLCD server did not answer',
];

/** the name of a scene's files: plain letters and digits, or the place itself when the name has none */
export const slug = (m: Pick<Meta, 'name' | 'lat' | 'lon'>) => {
  const plain = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^-|-$/g, '');
  return /[a-z0-9]/i.test(m.name) ? plain(m.name) : plain(`${m.lat.toFixed(4)}, ${m.lon.toFixed(4)}`);
};

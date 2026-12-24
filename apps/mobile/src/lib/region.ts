interface Point {
  latitude: number;
  longitude: number;
}

/** The part of the map that shows every point, with some space around them. All of Tamil Nadu when there are none. */
export function regionFor(points: Point[]) {
  if (points.length === 0) return { latitude: 11.1271, longitude: 78.6569, latitudeDelta: 4, longitudeDelta: 4 };
  const lat = points.map((p) => p.latitude);
  const lng = points.map((p) => p.longitude);
  const [south, north, west, east] = [Math.min(...lat), Math.max(...lat), Math.min(...lng), Math.max(...lng)];
  return { latitude: (south + north) / 2, longitude: (west + east) / 2, latitudeDelta: Math.max(0.2, (north - south) * 1.3), longitudeDelta: Math.max(0.2, (east - west) * 1.3) };
}

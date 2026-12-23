/** Where the app opens when a message or push is tapped. Unknown data opens the home screen. */
export type Destination =
  | { view: 'buy'; screen: 'home' }
  | { view: 'buy'; screen: 'detail'; listingId: number }
  | { view: 'buy'; screen: 'enquiries' }
  | { view: 'sell'; screen: 'myListings' }
  | { view: 'sell'; screen: 'enquiries' };

function id(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  return Number(value);
}

export function destinationFor(data: Record<string, string> | undefined): Destination {
  const screen = data?.screen;
  const listingId = id(data?.listing_id);
  switch (screen) {
    case 'listing':
      return listingId === null ? { view: 'buy', screen: 'home' } : { view: 'buy', screen: 'detail', listingId };
    case 'enquiry':
      return { view: 'buy', screen: 'enquiries' };
    case 'enquiries':
      return { view: 'sell', screen: 'enquiries' };
    case 'my_listing':
      return { view: 'sell', screen: 'myListings' };
    default:
      return data?.view === 'sell' ? { view: 'sell', screen: 'myListings' } : { view: 'buy', screen: 'home' };
  }
}

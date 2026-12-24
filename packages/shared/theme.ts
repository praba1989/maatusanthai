// The "Santhai" theme from PLAN.md section 9. The app and the admin panel both use these values.
// Do not put fixed colour values in components; add them here.

export const theme = {
  color: {
    primary: '#1F5C3F', // neem green: main buttons, links, active tab
    primaryTint: '#E3F0E7', // selected chips, soft backgrounds
    onPrimary: '#FFFFFF',
    accent: '#F2B01E', // turmeric: price tag, Sell view, highlights
    onAccent: '#1B241E', // always dark text on turmeric, never white
    danger: '#B3261E', // horn red: errors, delete, reject only
    dangerTint: '#FBE6E4',
    background: '#F7F9F4',
    cream: '#FBF6E8', // page background of the mobile app and the website; the admin panel uses `background`
    mapArea: '#1F5C3F33', // primary, see-through: the area circle on the map
    forest: '#12352A', // website only: dark first screen and steps
    grass: '#3F8F4E', // website only: drawn grass, never behind text
    soil: '#2C1C13', // website only: earth sections and footer
    surface: '#FFFFFF',
    text: '#1B241E',
    textMuted: '#536058',
    border: '#D5DDD6', // dividers
    borderInput: '#7D8A82', // form fields
  },
  status: {
    live: { bg: '#E3F0E7', text: '#1F5C3F' },
    pending: { bg: '#FFF1CC', text: '#7A4B00' },
    onHold: { bg: '#E8ECEF', text: '#4A5560' },
    sold: { bg: '#E4ECF8', text: '#234E8C' },
    rejected: { bg: '#FBE6E4', text: '#B3261E' },
  },
  font: { family: 'Mukta Malar' }, // one family for Tamil and English
  type: {
    // size / line height
    price: [24, 32],
    title: [22, 32],
    heading: [18, 28],
    body: [16, 26],
    label: [14, 22], // smallest text allowed in the app
    tab: [12, 18], // only the words under the icons of the bottom menu
  },
  space: [4, 8, 12, 16, 24, 32],
  radius: { field: 8, card: 12, tile: 16, panel: 22, chip: 999 }, // tile and panel: mobile app and website
  touchTarget: 48,
} as const;

export type Theme = typeof theme;

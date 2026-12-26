import { createContext, useContext } from 'react';

/** False in an Android build made without a Google Maps key: a map would then be an empty box. */
export const MapsContext = createContext(true);

export const useHasMap = () => useContext(MapsContext);

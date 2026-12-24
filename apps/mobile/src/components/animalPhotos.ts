import type { ImageSourcePropType } from 'react-native';

import buffalo from '../assets/animals/buffalo.jpg';
import bull from '../assets/animals/bull.jpg';
import cow from '../assets/animals/cow.jpg';
import goat from '../assets/animals/goat.jpg';
import sheep from '../assets/animals/sheep.jpg';

/** One photo for each animal type. A type added later in the admin panel has none and shows a drawing. */
export const animalPhotos: Partial<Record<string, ImageSourcePropType>> = { cow, bull, buffalo, goat, sheep };

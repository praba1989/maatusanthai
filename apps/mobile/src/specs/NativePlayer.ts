import { TurboModuleRegistry, type TurboModule } from 'react-native';

/** Android code: android/app/src/main/java/com/maatusanthai/app/PlayerActivity.kt. iOS has none yet. */
export interface Spec extends TurboModule {
  /** Plays a video full screen inside the app. The two texts are for the close button and for a video that does not play. */
  play(url: string, closeLabel: string, errorText: string): void;
}

export default TurboModuleRegistry.get<Spec>('Player');

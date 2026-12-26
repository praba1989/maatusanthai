import { TurboModuleRegistry, type TurboModule } from 'react-native';

/** Android code: android/app/src/main/java/com/maatusanthai/app/SpeechModule.kt. iOS has none yet. */
export interface Spec extends TurboModule {
  /** Opens the phone's own speech window. Gives what it may have heard, the best guess first; empty when cancelled. */
  listen(language: string, prompt: string): Promise<ReadonlyArray<string>>;
}

export default TurboModuleRegistry.get<Spec>('Speech');

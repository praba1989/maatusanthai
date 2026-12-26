import { Linking } from 'react-native';

import NativePlayer from '../specs/NativePlayer';

/** Plays a video full screen inside the app. iOS has no player of ours yet, so there the phone opens it. */
export function playVideo(url: string, labels: { close: string; failed: string }): void {
  if (NativePlayer) NativePlayer.play(url, labels.close, labels.failed);
  else void Linking.openURL(url);
}

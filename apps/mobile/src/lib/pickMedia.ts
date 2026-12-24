import { launchCamera, launchImageLibrary, type Asset, type ImagePickerResponse } from 'react-native-image-picker';

import type { DraftMedia, MediaKind } from '../drafts/types';
import { keepFile } from './files';

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

export type PickSource = 'camera' | 'gallery';

function first(response: ImagePickerResponse): Asset | null {
  if (response.errorCode) throw new Error(response.errorCode); // no camera, or not allowed
  if (response.didCancel) return null;
  return response.assets?.[0] ?? null;
}

/** Takes or chooses one photo or video and keeps a copy in the app's folder. Null: the seller cancelled. Throws when it cannot open. */
export async function pickMedia(kind: MediaKind, source: PickSource, localId: string): Promise<DraftMedia | null> {
  const isVideo = kind === 'video';
  const options = isVideo
    ? { mediaType: 'video' as const, durationLimit: 60, videoQuality: 'medium' as const }
    : { mediaType: 'photo' as const, quality: 0.8 as const, maxWidth: 2000, maxHeight: 2000 };
  const response = source === 'camera' ? await launchCamera(options) : await launchImageLibrary({ ...options, selectionLimit: 1 });
  const asset = first(response);
  if (!asset?.uri) return null;
  // iPhones say "image/jpg", which is not a real type name.
  const contentType = asset.type?.replace('image/jpg', 'image/jpeg') ?? (isVideo ? 'video/mp4' : 'image/jpeg');
  const path = await keepFile(asset.uri, `${localId}.${EXTENSION[contentType] ?? 'bin'}`);
  return { localId, kind, path, contentType, size: asset.fileSize ?? 0, serverId: null, state: 'waiting', progress: 0, error: null };
}

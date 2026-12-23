import ReactNativeBlobUtil from 'react-native-blob-util';

/** Files of drafts are copied into the app's own folder, so they survive a restart and gallery clean-ups. */
const DIR = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/drafts`;

function plainPath(uri: string): string {
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri;
}

/** Where a kept file is now. iOS can move the app's folder on an update, so only the file name of a saved path is trusted. */
export function keptPath(path: string): string {
  return `${DIR}/${path.slice(path.lastIndexOf('/') + 1)}`;
}

export async function keepFile(uri: string, name: string): Promise<string> {
  if (!(await ReactNativeBlobUtil.fs.exists(DIR))) await ReactNativeBlobUtil.fs.mkdir(DIR);
  const dest = `${DIR}/${name}`;
  if (uri.startsWith('content://')) {
    await ReactNativeBlobUtil.fs.cp(uri, dest);
  } else {
    await ReactNativeBlobUtil.fs.cp(plainPath(uri), dest);
  }
  return dest;
}

export async function deleteFile(path: string): Promise<void> {
  try {
    if (await ReactNativeBlobUtil.fs.exists(keptPath(path))) await ReactNativeBlobUtil.fs.unlink(keptPath(path));
  } catch {
    /* already gone */
  }
}

export async function fileExists(path: string): Promise<boolean> {
  return ReactNativeBlobUtil.fs.exists(keptPath(path));
}

/** PUTs a file to a presigned link, with progress from 0 to 1. Returns the HTTP status. */
export async function putFile(url: string, headers: Record<string, string>, path: string, onProgress: (fraction: number) => void): Promise<number> {
  const response = await ReactNativeBlobUtil.fetch('PUT', url, headers, ReactNativeBlobUtil.wrap(keptPath(path))).uploadProgress({ interval: 250 }, (written, total) => {
    const sent = Number(written);
    const size = Number(total);
    if (size > 0) onProgress(Math.min(1, sent / size));
  });
  return response.info().status;
}

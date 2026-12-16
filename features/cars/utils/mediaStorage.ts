import { File, Paths } from 'expo-file-system';

/**
 * Car images and insurance PDFs are stored as files in the app's document
 * directory and referenced from the car data by URI.
 *
 * Absolute URIs are fragile: on iOS the app container path changes after a
 * reinstall/restore, and a URI from another phone never exists locally. These
 * helpers resolve stored URIs by file name against the current document
 * directory, and copy picked files out of temporary/cache locations so they
 * are not purged by the OS.
 */

const isLocalUri = (uri: string) => uri.startsWith('file://') || uri.startsWith('/');

export const getFileName = (uri: string): string => {
  const clean = uri.split('?')[0].split('#')[0];
  return decodeURIComponent(clean.substring(clean.lastIndexOf('/') + 1));
};

const fileExists = (uri: string): boolean => {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
};

/**
 * Returns a URI that points to an existing file, or undefined if the file is
 * gone. Remote (http/content) URIs are returned unchanged.
 */
export const resolveLocalUri = (uri?: string): string | undefined => {
  if (!uri) return undefined;
  if (!isLocalUri(uri)) return uri;
  if (fileExists(uri)) return uri;

  const name = getFileName(uri);
  if (!name) return undefined;
  const candidate = new File(Paths.document, name);
  return candidate.exists ? candidate.uri : undefined;
};

/**
 * Copies a file into the document directory (if it is not already there) and
 * returns the new URI.
 */
export const persistToDocuments = (sourceUri: string, prefix: string): string => {
  const source = new File(sourceUri.startsWith('/') ? `file://${sourceUri}` : sourceUri);
  if (source.uri.startsWith(Paths.document.uri)) return source.uri;

  const originalName = getFileName(source.uri) || 'file';
  const dest = new File(Paths.document, `${prefix}-${Date.now()}-${originalName}`);
  if (dest.exists) dest.delete();
  source.copy(dest);
  return dest.uri;
};

export const deleteDocumentFile = (uri?: string) => {
  const resolved = resolveLocalUri(uri);
  if (!resolved || !resolved.startsWith(Paths.document.uri)) return;
  try {
    new File(resolved).delete();
  } catch {
    // best effort
  }
};

export interface ExportedMedia {
  name: string;
  data: string; // base64
}

/** Reads a stored file as base64 for embedding in an export, if it exists. */
export const readMediaForExport = async (uri?: string): Promise<ExportedMedia | undefined> => {
  const resolved = resolveLocalUri(uri);
  if (!resolved || !isLocalUri(resolved)) return undefined;
  try {
    return { name: getFileName(resolved), data: await new File(resolved).base64() };
  } catch {
    return undefined;
  }
};

/** Writes embedded media into the document directory and returns its URI. */
export const writeImportedMedia = (media: ExportedMedia): string | undefined => {
  try {
    const name = getFileName(media.name) || `media-${Date.now()}`;
    const dest = new File(Paths.document, name);
    if (dest.exists) dest.delete();
    dest.create();
    dest.write(media.data, { encoding: 'base64' });
    return dest.uri;
  } catch (error) {
    console.error('Failed to write imported media:', error);
    return undefined;
  }
};

import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import template from '../../../assets/import-template/garage-flow-export-template.json';
import { Car } from '../types/car.types';
import { CategoryItem, MaintTypeItem } from '../types/taxonomy.types';
import { ExportedMedia, getFileName, readMediaForExport, resolveLocalUri, writeImportedMedia } from './mediaStorage';

interface CarExportEnvelope {
  version: 2 | 3;
  categories: CategoryItem[];
  maintTypes: MaintTypeItem[];
  cars: Car[];
  /** v3+: car images and documents embedded as base64, keyed by file name. */
  media?: Record<string, ExportedMedia>;
}

const collectMedia = async (cars: Car[]): Promise<Record<string, ExportedMedia>> => {
  const uris = cars.flatMap((car) => [
    car.imageUrl,
    ...(car.insuranceHistory ?? []).map((r) => r.pdfUri),
  ]);
  const media: Record<string, ExportedMedia> = {};
  for (const uri of uris) {
    if (!uri) continue;
    const key = getFileName(uri);
    if (!key || media[key]) continue;
    const entry = await readMediaForExport(uri);
    if (entry) media[key] = entry;
  }
  return media;
};

/**
 * Restores embedded media to this device and rewrites the car's file URIs to
 * point at the local copies. References that cannot be resolved are dropped so
 * the UI does not try to open files that do not exist.
 */
const restoreMedia = (cars: Car[], media: Record<string, ExportedMedia>): Car[] => {
  const written = new Map<string, string | undefined>();
  const relink = (uri?: string): string | undefined => {
    if (!uri) return undefined;
    const key = getFileName(uri);
    const entry = media[key];
    if (entry) {
      if (!written.has(key)) written.set(key, writeImportedMedia(entry));
      return written.get(key);
    }
    return resolveLocalUri(uri);
  };

  return cars.map((car) => ({
    ...car,
    imageUrl: relink(car.imageUrl),
    insuranceHistory: car.insuranceHistory?.map((r) => ({ ...r, pdfUri: relink(r.pdfUri) })),
  }));
};

export const isValidCar = (obj: unknown): obj is Car => {
  if (typeof obj !== 'object' || obj === null) return false;
  const car = obj as Record<string, unknown>;
  return (
    typeof car.id === 'string' &&
    typeof car.make === 'string' &&
    typeof car.model === 'string' &&
    typeof car.year === 'number' &&
    typeof car.licensePlate === 'string' &&
    typeof car.fuel === 'string'
  );
};

export const exportCarsToFile = async (cars: Car[], categories: CategoryItem[], maintTypes: MaintTypeItem[], setIsLoading?: (loading: boolean) => void): Promise<{ success: boolean; filePath?: string; shared?: boolean }> => {
  let jsonData: string;
  const fileName = `garage-flow-export-${new Date().toISOString().split('T')[0]}`;

  if (cars.length === 0) {
    jsonData = JSON.stringify(template, null, 2);
  } else {
    setIsLoading?.(true);
    const media = await collectMedia(cars);
    setIsLoading?.(false);
    const envelope: CarExportEnvelope = { version: 3, categories, maintTypes, cars, media };
    jsonData = JSON.stringify(envelope, null, 2);
  }

  return saveOrShareFile({
    fileName,
    extension: 'json',
    data: jsonData,
    mimeType: 'application/json',
    uti: 'public.json',
    dialogTitle: 'Export Car List',
    setIsLoading,
  });
};

export interface SaveOrShareOptions {
  /** File name without extension. */
  fileName: string;
  extension: string;
  data: string;
  encoding?: 'utf8' | 'base64';
  mimeType: string;
  /** iOS Uniform Type Identifier, used by the share sheet. */
  uti?: string;
  dialogTitle?: string;
  setIsLoading?: (loading: boolean) => void;
}

export type SaveOrShareResult = { success: boolean; filePath?: string; shared?: boolean };

/**
 * Android: asks for a folder and writes the file there.
 * iOS: writes the file to the cache and opens the share sheet.
 */
export const saveOrShareFile = async ({
  fileName,
  extension,
  data,
  encoding = 'utf8',
  mimeType,
  uti,
  dialogTitle,
  setIsLoading,
}: SaveOrShareOptions): Promise<SaveOrShareResult> => {
  if (Platform.OS === 'android') {
    const permissions = await StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!permissions.granted) {
      return { success: false };
    }

    setIsLoading?.(true);
    try {
      // Android appends the extension based on the MIME type.
      const fileUri = await StorageAccessFramework.createFileAsync(
        permissions.directoryUri,
        fileName,
        mimeType,
      );
      await StorageAccessFramework.writeAsStringAsync(fileUri, data, { encoding });
      return { success: true, filePath: fileUri, shared: false };
    } finally {
      setIsLoading?.(false);
    }
  }

  // iOS: write to cache and share
  const file = new File(Paths.cache, `${fileName}.${extension}`);
  if (file.exists) {
    file.delete();
  }
  file.create();
  file.write(data, { encoding });

  const filePath = file.uri;
  const canShare = await Sharing.isAvailableAsync();

  if (canShare) {
    setIsLoading?.(true);
    try {
      await Sharing.shareAsync(filePath, { mimeType, UTI: uti, dialogTitle });
    } finally {
      setIsLoading?.(false);
    }
    return { success: true, filePath, shared: true };
  }

  return { success: true, filePath, shared: false };
};

export const pickAndReadCarFile = async (setIsLoading?: (loading: boolean) => void): Promise<{ canceled: true } | { canceled: false; cars: Car[]; categories: CategoryItem[]; maintTypes: MaintTypeItem[] }> => {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/json',
    copyToCacheDirectory: true,
  });

  if (result.canceled) {
    return { canceled: true };
  }

  setIsLoading?.(true);
  const fileUri = result.assets[0].uri;
  const importedFile = new File(fileUri);
  const fileContent = await importedFile.text();
  setIsLoading?.(false);

  const raw: unknown = JSON.parse(fileContent);
  let rawCars: unknown[];
  let importedCategories: CategoryItem[] = [];
  let importedMaintTypes: MaintTypeItem[] = [];
  let importedMedia: Record<string, ExportedMedia> = {};

  if (Array.isArray(raw)) {
    rawCars = raw;
  } else if (
    raw !== null &&
    typeof raw === 'object' &&
    ((raw as CarExportEnvelope).version === 2 || (raw as CarExportEnvelope).version === 3) &&
    Array.isArray((raw as CarExportEnvelope).cars) &&
    Array.isArray((raw as CarExportEnvelope).categories)
  ) {
    rawCars = (raw as CarExportEnvelope).cars;
    importedCategories = (raw as CarExportEnvelope).categories;
    importedMaintTypes = (raw as CarExportEnvelope).maintTypes ?? [];
    importedMedia = (raw as CarExportEnvelope).media ?? {};
  } else {
    throw new Error('Invalid format: unrecognized file structure');
  }

  if (!rawCars.every(isValidCar)) {
    throw new Error('Invalid car data: missing required fields');
  }

  const cars = restoreMedia(rawCars as Car[], importedMedia);

  return { canceled: false, cars, categories: importedCategories, maintTypes: importedMaintTypes };
};

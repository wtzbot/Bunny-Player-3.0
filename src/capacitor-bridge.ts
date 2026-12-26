import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem, type FileInfo } from '@capacitor/filesystem';

export interface NativeMediaFile {
  name: string;
  size: number;
  type: string;
  folder: string;
  relPath: string;
  uri: string;
  url: string;
  isNativeFile: true;
  handle: null;
  file: null;
}

export interface NativeScanResult {
  granted: boolean;
  denied?: boolean;
  files: NativeMediaFile[];
  scannedFolders: string[];
  error?: string;
}

interface BunnyNativeBridge {
  isNative: () => boolean;
  getPlatform: () => string;
  convertFileSrc: (uri: string) => string;
  scanDeviceMedia: (opts?: { forcePermission?: boolean }) => Promise<NativeScanResult>;
}

declare global {
  interface Window {
    __bunnyNative?: BunnyNativeBridge;
  }
}

const SCAN_ROOT_FOLDERS = ['Movies', 'Download', 'DCIM', 'Videos', 'Music'];
const PERM_REQUESTED_KEY = 'bunny_native_storage_requested';
const MAX_SCAN_DEPTH = 4;

const VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
  ogv: 'video/ogg',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  flv: 'video/x-flv',
  wmv: 'video/x-ms-wmv',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
};

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  opus: 'audio/opus',
  weba: 'audio/webm',
};

function getMimeType(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.');
  if (dot === -1) return null;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return VIDEO_MIME[ext] || AUDIO_MIME[ext] || null;
}

function shouldSkipDir(name: string, relPath: string): boolean {
  if (!name || name.startsWith('.')) return true;
  const normalized = relPath.toLowerCase();
  return (
    normalized.startsWith('android/data') ||
    normalized.startsWith('android/obb') ||
    normalized.includes('/.thumbnails') ||
    normalized.includes('/thumbnails')
  );
}

async function ensureStoragePermission(forcePermission = false): Promise<boolean> {
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage === 'granted') {
      return true;
    }

    const alreadyRequested = localStorage.getItem(PERM_REQUESTED_KEY) === '1';
    if (!forcePermission && alreadyRequested) {
      return false;
    }

    localStorage.setItem(PERM_REQUESTED_KEY, '1');
    const requested = await Filesystem.requestPermissions();
    return requested.publicStorage === 'granted';
  } catch (err) {
    console.warn('[BunnyNative] Permission check failed:', err);
    return false;
  }
}

async function scanDirectory(
  relPath: string,
  rootFolder: string,
  depth: number,
  seenUris: Set<string>,
  out: NativeMediaFile[]
): Promise<boolean> {
  if (depth > MAX_SCAN_DEPTH) return false;

  let entries: FileInfo[] = [];
  try {
    const res = await Filesystem.readdir({
      directory: Directory.ExternalStorage,
      path: relPath,
    });
    entries = res.files || [];
  } catch {
    return false;
  }

  for (const entry of entries) {
    const name = entry.name || '';
    if (!name || name.startsWith('.')) continue;

    const childPath = relPath ? `${relPath}/${name}` : name;

    if (entry.type === 'directory') {
      if (shouldSkipDir(name, childPath)) continue;
      await scanDirectory(childPath, rootFolder, depth + 1, seenUris, out);
      continue;
    }

    const mime = getMimeType(name);
    if (!mime) continue;

    let uri = entry.uri || '';
    if (!uri) {
      try {
        const uriRes = await Filesystem.getUri({
          directory: Directory.ExternalStorage,
          path: childPath,
        });
        uri = uriRes.uri || '';
      } catch {
        continue;
      }
    }

    if (!uri || seenUris.has(uri)) continue;
    seenUris.add(uri);

    const srcUrl = Capacitor.convertFileSrc(uri);
    const parentLabel = relPath.split('/').pop() || rootFolder;

    out.push({
      name,
      size: typeof entry.size === 'number' ? entry.size : 0,
      type: mime,
      folder: parentLabel,
      relPath: childPath,
      uri,
      url: srcUrl,
      isNativeFile: true,
      handle: null,
      file: null,
    });
  }

  return true;
}

const bridge: BunnyNativeBridge = {
  isNative: () => Capacitor.isNativePlatform(),
  getPlatform: () => Capacitor.getPlatform(),
  convertFileSrc: (uri: string) => Capacitor.convertFileSrc(uri),
  scanDeviceMedia: async (opts?: { forcePermission?: boolean }): Promise<NativeScanResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { granted: false, files: [], scannedFolders: [] };
    }

    try {
      const granted = await ensureStoragePermission(Boolean(opts?.forcePermission));
      if (!granted) {
        return { granted: false, denied: true, files: [], scannedFolders: [] };
      }

      const files: NativeMediaFile[] = [];
      const seenUris = new Set<string>();
      const scannedFolders: string[] = [];

      for (const folder of SCAN_ROOT_FOLDERS) {
        const ok = await scanDirectory(folder, folder, 0, seenUris, files);
        if (ok) scannedFolders.push(folder);
      }

      files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      return { granted: true, files, scannedFolders };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyNative] Media scan failed:', message);
      return { granted: false, files: [], scannedFolders: [], error: message };
    }
  },
};

window.__bunnyNative = bridge;
window.dispatchEvent(new CustomEvent('bunny-native-ready', { detail: { native: bridge.isNative() } }));

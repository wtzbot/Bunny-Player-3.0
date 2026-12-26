import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem, type FileInfo } from '@capacitor/filesystem';

export interface NativeMediaFile {
  name: string;
  size: number;
  mtime: number;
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

export interface NativeDeleteResult {
  ok: boolean;
  error?: string;
}

interface BunnyNativeBridge {
  isNative: () => boolean;
  getPlatform: () => string;
  convertFileSrc: (uri: string) => string;
  checkStoragePermission: () => Promise<boolean>;
  requestStoragePermission: () => Promise<boolean>;
  scanDeviceMedia: (opts?: { forcePermission?: boolean }) => Promise<NativeScanResult>;
  deleteDeviceFile: (file: { relPath?: string; uri?: string }) => Promise<NativeDeleteResult>;
}

declare global {
  interface Window {
    __bunnyNative?: BunnyNativeBridge;
  }
}

const FALLBACK_ROOT_FOLDERS = ['Movies', 'Download', 'DCIM', 'Videos', 'Music', 'Documents'];
const PERM_REQUESTED_KEY = 'bunny_native_storage_requested';
const MAX_SCAN_DEPTH = 7;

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
    normalized === 'android/data' ||
    normalized.startsWith('android/data/') ||
    normalized === 'android/obb' ||
    normalized.startsWith('android/obb/') ||
    normalized.includes('/.thumbnails') ||
    normalized.endsWith('/thumbnails') ||
    normalized === 'thumbnails' ||
    normalized === 'lost.dir'
  );
}

function normalizeMtime(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const asNum = Number(val);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function isSafeRelPath(relPath: string): boolean {
  if (!relPath || relPath.startsWith('/')) return false;
  const parts = relPath.split('/');
  return parts.every((part) => part !== '..' && part !== '.');
}

async function checkStoragePermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const status = await Filesystem.checkPermissions();
    return status.publicStorage === 'granted';
  } catch (err) {
    console.warn('[BunnyNative] Permission check failed:', err);
    return false;
  }
}

async function requestStoragePermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    localStorage.setItem(PERM_REQUESTED_KEY, '1');
    const requested = await Filesystem.requestPermissions();
    return requested.publicStorage === 'granted';
  } catch (err) {
    console.warn('[BunnyNative] Permission request failed:', err);
    return false;
  }
}

async function ensureStoragePermission(forcePermission = false): Promise<boolean> {
  const alreadyGranted = await checkStoragePermission();
  if (alreadyGranted) return true;

  const alreadyRequested = localStorage.getItem(PERM_REQUESTED_KEY) === '1';
  if (!forcePermission && alreadyRequested) {
    return false;
  }

  return requestStoragePermission();
}

async function scanDirectory(
  relPath: string,
  depth: number,
  seenDirs: Set<string>,
  seenUris: Set<string>,
  out: NativeMediaFile[]
): Promise<boolean> {
  if (depth > MAX_SCAN_DEPTH) return false;
  const dirKey = relPath.toLowerCase();
  if (seenDirs.has(dirKey)) return false;
  seenDirs.add(dirKey);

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
      await scanDirectory(childPath, depth + 1, seenDirs, seenUris, out);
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
    const parentLabel = relPath ? (relPath.split('/').pop() || 'Internal Storage') : 'Internal Storage';

    out.push({
      name,
      size: typeof entry.size === 'number' ? entry.size : 0,
      mtime: normalizeMtime(entry.mtime),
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
  checkStoragePermission,
  requestStoragePermission,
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
      const seenDirs = new Set<string>();
      const seenUris = new Set<string>();
      const scannedFolders: string[] = [];

      // Full recursive scan starting at ExternalStorage root (skips hidden '.' folders & Android/data)
      const rootOk = await scanDirectory('', 0, seenDirs, seenUris, files);
      if (rootOk) {
        scannedFolders.push('Internal Storage');
      }

      // Fallback to common media folders if root enumeration failed or returned nothing
      if (!rootOk || files.length === 0) {
        for (const folder of FALLBACK_ROOT_FOLDERS) {
          const ok = await scanDirectory(folder, 0, seenDirs, seenUris, files);
          if (ok) scannedFolders.push(folder);
        }
      }

      files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      return { granted: true, files, scannedFolders };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyNative] Media scan failed:', message);
      return { granted: false, files: [], scannedFolders: [], error: message };
    }
  },
  deleteDeviceFile: async (file: { relPath?: string; uri?: string }): Promise<NativeDeleteResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }

    const relPath = typeof file?.relPath === 'string' ? file.relPath.trim() : '';
    const uri = typeof file?.uri === 'string' ? file.uri.trim() : '';

    if (!relPath && !uri) {
      return { ok: false, error: 'Missing file path' };
    }

    let lastError = 'Unable to delete file from device storage.';

    if (relPath && isSafeRelPath(relPath)) {
      try {
        await Filesystem.deleteFile({
          directory: Directory.ExternalStorage,
          path: relPath,
        });
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        console.warn('[BunnyNative] deleteFile(relPath) failed, trying URI fallback:', lastError);
      }
    }

    if (uri) {
      try {
        await Filesystem.deleteFile({ path: uri });
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        console.warn('[BunnyNative] deleteFile(uri) failed:', lastError);
      }
    }

    return { ok: false, error: lastError };
  },
};

window.__bunnyNative = bridge;
window.dispatchEvent(new CustomEvent('bunny-native-ready', { detail: { native: bridge.isNative() } }));

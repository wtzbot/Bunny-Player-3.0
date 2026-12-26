import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem, type FileInfo } from '@capacitor/filesystem';
import { StatusBar, Style } from '@capacitor/status-bar';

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
  isHidden?: boolean;
  isVaultFile?: boolean;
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

export interface NativeVaultMoveResult {
  ok: boolean;
  name?: string;
  path?: string;
  error?: string;
}

export interface NativeVaultListResult {
  ok: boolean;
  files: NativeMediaFile[];
  error?: string;
}

interface BunnyImmersiveNative {
  enterImmersive?: () => void;
  exitImmersive?: () => void;
}

interface BunnyPermissionsNative {
  hasMediaPermissions?: () => boolean;
  requestMediaPermissions?: () => void;
  openAppSettings?: () => void;
}

interface AndroidDeviceBridge {
  setBrightness?: (level: number) => void;
  resetBrightness?: () => void;
  getBrightness?: () => number;
  setOrientationMode?: (mode: 'sensor' | 'landscape' | 'portrait' | 'unspecified') => void;
}

interface BunnyNativeBridge {
  isNative: () => boolean;
  getPlatform: () => string;
  convertFileSrc: (uri: string) => string;
  checkStoragePermission: () => Promise<boolean>;
  requestStoragePermission: () => Promise<boolean>;
  openAppSettings: () => void;
  scanDeviceMedia: (opts?: {
    forcePermission?: boolean;
    skipPermissionRequest?: boolean;
    includeHidden?: boolean;
  }) => Promise<NativeScanResult>;
  deleteDeviceFile: (file: { relPath?: string; uri?: string }) => Promise<NativeDeleteResult>;
  moveToPrivateVault: (file: { relPath?: string; uri?: string; name?: string }) => Promise<NativeVaultMoveResult>;
  listVaultMedia: () => Promise<NativeVaultListResult>;
  restoreFromPrivateVault: (file: { relPath?: string; name?: string }) => Promise<NativeVaultMoveResult>;
  enterFullscreenImmersive: () => Promise<void>;
  exitFullscreenImmersive: () => Promise<void>;
  setScreenBrightness: (level01: number) => boolean;
  getScreenBrightness: () => number | null;
  resetScreenBrightness: () => void;
  setOrientationMode: (mode: 'sensor' | 'landscape' | 'portrait' | 'unspecified') => void;
}

declare global {
  interface Window {
    __bunnyNative?: BunnyNativeBridge;
    __bunnyPlaybackActive?: boolean;
    BunnyImmersive?: BunnyImmersiveNative;
    BunnyPermissions?: BunnyPermissionsNative;
    AndroidBridge?: AndroidDeviceBridge;
  }
}

const VAULT_DIR = '.BunnyVault';
const RESTORE_DIR = 'Movies';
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

function isProtectedVaultPath(name: string, relPath: string): boolean {
  const lowerName = (name || '').toLowerCase();
  const lowerPath = (relPath || '').toLowerCase();
  return (
    lowerName === VAULT_DIR.toLowerCase() ||
    lowerPath === VAULT_DIR.toLowerCase() ||
    lowerPath.startsWith(`${VAULT_DIR.toLowerCase()}/`) ||
    lowerPath.includes(`/${VAULT_DIR.toLowerCase()}/`) ||
    lowerPath.endsWith(`/${VAULT_DIR.toLowerCase()}`)
  );
}

function shouldSkipDir(name: string, relPath: string, includeHidden: boolean): boolean {
  if (!name) return true;
  // ALWAYS exclude .BunnyVault regardless of Show Hidden Files toggle
  if (isProtectedVaultPath(name, relPath)) return true;

  const normalized = relPath.toLowerCase();
  // Android 11+ restricts Android/data and Android/obb at OS level
  if (
    normalized === 'android/data' ||
    normalized.startsWith('android/data/') ||
    normalized === 'android/obb' ||
    normalized.startsWith('android/obb/') ||
    normalized === 'lost.dir'
  ) {
    return true;
  }

  if (!includeHidden) {
    if (name.startsWith('.')) return true;
    if (normalized.includes('/.thumbnails') || normalized.endsWith('/thumbnails') || normalized === 'thumbnails') {
      return true;
    }
  }

  return false;
}

function isHiddenPath(name: string, relPath: string): boolean {
  if (name.startsWith('.')) return true;
  return relPath.split('/').some((part) => part.startsWith('.'));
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
  return parts.every((part) => part !== '' && part !== '..' && part !== '.');
}

function sanitizeFileName(raw: string): string {
  const base = (raw || 'media.mp4').split('/').pop()?.split('\\').pop() || 'media.mp4';
  const cleaned = base.replace(/[<>:"|?*\x00-\x1F]/g, '_').trim();
  return cleaned || `media_${Date.now()}.mp4`;
}

function withTimestampSuffix(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName}_${Date.now()}`;
  return `${fileName.slice(0, dot)}_${Date.now()}${fileName.slice(dot)}`;
}

async function fileExistsInExternal(relPath: string): Promise<boolean> {
  try {
    await Filesystem.stat({
      directory: Directory.ExternalStorage,
      path: relPath,
    });
    return true;
  } catch {
    return false;
  }
}

async function resolveUniqueTargetPath(dir: string, fileName: string): Promise<{ name: string; relPath: string }> {
  const cleanName = sanitizeFileName(fileName);
  let candidate = `${dir}/${cleanName}`;
  if (!(await fileExistsInExternal(candidate))) {
    return { name: cleanName, relPath: candidate };
  }
  const suffixed = withTimestampSuffix(cleanName);
  candidate = `${dir}/${suffixed}`;
  return { name: suffixed, relPath: candidate };
}

async function ensureDirectoryExists(dir: string): Promise<void> {
  try {
    await Filesystem.mkdir({
      directory: Directory.ExternalStorage,
      path: dir,
      recursive: true,
    });
  } catch {
    // Directory likely already exists
  }
}

async function ensureVaultDir(): Promise<void> {
  await ensureDirectoryExists(VAULT_DIR);
  const nomediaPath = `${VAULT_DIR}/.nomedia`;
  if (!(await fileExistsInExternal(nomediaPath))) {
    try {
      await Filesystem.writeFile({
        directory: Directory.ExternalStorage,
        path: nomediaPath,
        data: '',
        encoding: Encoding.UTF8,
      });
    } catch (err) {
      console.warn('[BunnyVault] Could not create .nomedia:', err);
    }
  }
}

async function moveFileExternal(fromPath: string, toPath: string): Promise<void> {
  try {
    await Filesystem.rename({
      directory: Directory.ExternalStorage,
      from: fromPath,
      toDirectory: Directory.ExternalStorage,
      to: toPath,
    });
  } catch {
    await Filesystem.copy({
      directory: Directory.ExternalStorage,
      from: fromPath,
      toDirectory: Directory.ExternalStorage,
      to: toPath,
    });
    await Filesystem.deleteFile({
      directory: Directory.ExternalStorage,
      path: fromPath,
    });
  }
}

async function checkStoragePermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    if (window.BunnyPermissions && typeof window.BunnyPermissions.hasMediaPermissions === 'function') {
      return Boolean(window.BunnyPermissions.hasMediaPermissions());
    }
  } catch {}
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
    if (window.BunnyPermissions && typeof window.BunnyPermissions.requestMediaPermissions === 'function') {
      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const onResult = (ev: Event) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('bunny-permissions-result', onResult);
          const detail = (ev as CustomEvent<{ granted?: boolean }>).detail;
          resolve(Boolean(detail?.granted));
        };
        window.addEventListener('bunny-permissions-result', onResult);
        try {
          window.BunnyPermissions?.requestMediaPermissions?.();
        } catch {
          if (!settled) {
            settled = true;
            window.removeEventListener('bunny-permissions-result', onResult);
            resolve(false);
          }
        }
        setTimeout(() => {
          if (!settled) {
            settled = true;
            window.removeEventListener('bunny-permissions-result', onResult);
            resolve(Boolean(window.BunnyPermissions?.hasMediaPermissions?.()));
          }
        }, 60000);
      });
    }
    const requested = await Filesystem.requestPermissions();
    return requested.publicStorage === 'granted';
  } catch (err) {
    console.warn('[BunnyNative] Permission request failed:', err);
    return false;
  }
}

function openAppSettings(): void {
  try {
    window.BunnyPermissions?.openAppSettings?.();
  } catch {}
}

async function ensureStoragePermission(forcePermission = false, skipPermissionRequest = false): Promise<boolean> {
  const alreadyGranted = await checkStoragePermission();
  if (alreadyGranted) return true;
  if (skipPermissionRequest) return false;
  const alreadyRequested = localStorage.getItem(PERM_REQUESTED_KEY) === '1';
  if (!forcePermission && alreadyRequested) return false;
  return requestStoragePermission();
}

async function scanDirectory(
  relPath: string,
  depth: number,
  includeHidden: boolean,
  seenDirs: Set<string>,
  seenUris: Set<string>,
  out: NativeMediaFile[]
): Promise<boolean> {
  if (depth > MAX_SCAN_DEPTH) return false;
  if (relPath && isProtectedVaultPath('', relPath)) return false;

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
    // Pause background I/O while a video is actively playing to prevent frame drops
    while (window.__bunnyPlaybackActive) {
      await new Promise((r) => setTimeout(r, 800));
    }

    const name = entry.name || '';
    if (!name) continue;

    const childPath = relPath ? `${relPath}/${name}` : name;

    // Never expose .BunnyVault in normal scans
    if (isProtectedVaultPath(name, childPath)) continue;

    if (entry.type === 'directory') {
      if (shouldSkipDir(name, childPath, includeHidden)) continue;
      await scanDirectory(childPath, depth + 1, includeHidden, seenDirs, seenUris, out);
      continue;
    }

    if (!includeHidden && name.startsWith('.')) continue;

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
      isHidden: isHiddenPath(name, childPath),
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
  openAppSettings,

  scanDeviceMedia: async (opts): Promise<NativeScanResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { granted: false, files: [], scannedFolders: [] };
    }

    try {
      const granted = await ensureStoragePermission(
        Boolean(opts?.forcePermission),
        Boolean(opts?.skipPermissionRequest)
      );
      if (!granted) {
        return { granted: false, denied: true, files: [], scannedFolders: [] };
      }

      const includeHidden = Boolean(opts?.includeHidden);
      const files: NativeMediaFile[] = [];
      const seenDirs = new Set<string>();
      const seenUris = new Set<string>();
      const scannedFolders: string[] = [];

      const rootOk = await scanDirectory('', 0, includeHidden, seenDirs, seenUris, files);
      if (rootOk) scannedFolders.push('Internal Storage');

      if (!rootOk || files.length === 0) {
        for (const folder of FALLBACK_ROOT_FOLDERS) {
          const ok = await scanDirectory(folder, 0, includeHidden, seenDirs, seenUris, files);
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

  deleteDeviceFile: async (file): Promise<NativeDeleteResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }

    const relPath = typeof file?.relPath === 'string' ? file.relPath.trim() : '';
    const uri = typeof file?.uri === 'string' ? file.uri.trim() : '';
    if (!relPath && !uri) return { ok: false, error: 'Missing file path' };

    let lastError = 'Unable to delete file from device storage.';
    if (relPath && isSafeRelPath(relPath)) {
      try {
        await Filesystem.deleteFile({ directory: Directory.ExternalStorage, path: relPath });
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (uri) {
      try {
        await Filesystem.deleteFile({ path: uri });
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    return { ok: false, error: lastError };
  },

  moveToPrivateVault: async (file): Promise<NativeVaultMoveResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }

    const relPath = typeof file?.relPath === 'string' ? file.relPath.trim() : '';
    const fileName = sanitizeFileName(file?.name || relPath || 'media.mp4');
    if (!relPath || !isSafeRelPath(relPath)) {
      return { ok: false, error: 'Invalid source file path' };
    }

    try {
      await ensureVaultDir();
      const target = await resolveUniqueTargetPath(VAULT_DIR, fileName);
      await moveFileExternal(relPath, target.relPath);
      return { ok: true, name: target.name, path: target.relPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyVault] moveToPrivateVault failed:', msg);
      return { ok: false, error: msg };
    }
  },

  listVaultMedia: async (): Promise<NativeVaultListResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, files: [], error: 'Not running on native Android' };
    }

    try {
      await ensureVaultDir();
      const res = await Filesystem.readdir({
        directory: Directory.ExternalStorage,
        path: VAULT_DIR,
      });

      const files: NativeMediaFile[] = [];
      for (const entry of res.files || []) {
        const name = entry.name || '';
        if (!name || name === '.nomedia' || entry.type === 'directory') continue;
        const mime = getMimeType(name);
        if (!mime) continue;

        const childPath = `${VAULT_DIR}/${name}`;
        let uri = entry.uri || '';
        if (!uri) {
          try {
            const uriRes = await Filesystem.getUri({ directory: Directory.ExternalStorage, path: childPath });
            uri = uriRes.uri || '';
          } catch {
            continue;
          }
        }
        if (!uri) continue;

        files.push({
          name,
          size: typeof entry.size === 'number' ? entry.size : 0,
          mtime: normalizeMtime(entry.mtime),
          type: mime,
          folder: 'Private Vault',
          relPath: childPath,
          uri,
          url: Capacitor.convertFileSrc(uri),
          isNativeFile: true,
          isHidden: true,
          isVaultFile: true,
          handle: null,
          file: null,
        });
      }

      files.sort((a, b) => b.mtime - a.mtime);
      return { ok: true, files };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyVault] listVaultMedia failed:', msg);
      return { ok: false, files: [], error: msg };
    }
  },

  restoreFromPrivateVault: async (file): Promise<NativeVaultMoveResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }

    const name = sanitizeFileName(file?.name || '');
    const fromPath = file?.relPath && isSafeRelPath(file.relPath) ? file.relPath : `${VAULT_DIR}/${name}`;
    if (!isProtectedVaultPath('', fromPath)) {
      return { ok: false, error: 'Invalid vault file path' };
    }

    try {
      await ensureDirectoryExists(RESTORE_DIR);
      const target = await resolveUniqueTargetPath(RESTORE_DIR, name);
      await moveFileExternal(fromPath, target.relPath);
      return { ok: true, name: target.name, path: target.relPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyVault] restoreFromPrivateVault failed:', msg);
      return { ok: false, error: msg };
    }
  },

  enterFullscreenImmersive: async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return;
    try { await StatusBar.setOverlaysWebView({ overlay: true }); } catch {}
    try { await StatusBar.hide(); } catch {}
    try { window.BunnyImmersive?.enterImmersive?.(); } catch {}
  },

  exitFullscreenImmersive: async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return;
    try { window.AndroidBridge?.setOrientationMode?.('unspecified'); } catch {}
    try { window.BunnyImmersive?.exitImmersive?.(); } catch {}
    try { await StatusBar.setOverlaysWebView({ overlay: false }); } catch {}
    try { await StatusBar.setBackgroundColor({ color: '#090909' }); } catch {}
    try { await StatusBar.setStyle({ style: Style.Dark }); } catch {}
    try { await StatusBar.show(); } catch {}
  },

  setScreenBrightness: (level01: number): boolean => {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.setBrightness === 'function') {
        const clamped = Math.max(0.01, Math.min(1, Number(level01) || 0.5));
        window.AndroidBridge.setBrightness(clamped);
        return true;
      }
    } catch {}
    return false;
  },

  getScreenBrightness: (): number | null => {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.getBrightness === 'function') {
        const val = window.AndroidBridge.getBrightness();
        if (typeof val === 'number' && Number.isFinite(val)) {
          return Math.max(0.01, Math.min(1, val));
        }
      }
    } catch {}
    return null;
  },

  resetScreenBrightness: (): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      window.AndroidBridge?.resetBrightness?.();
    } catch {}
  },

  setOrientationMode: (mode: 'sensor' | 'landscape' | 'portrait' | 'unspecified'): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      window.AndroidBridge?.setOrientationMode?.(mode);
    } catch {}
  },
};

if (Capacitor.isNativePlatform()) {
  StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  StatusBar.setBackgroundColor({ color: '#090909' }).catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
}

window.__bunnyNative = bridge;
window.dispatchEvent(new CustomEvent('bunny-native-ready', { detail: { native: bridge.isNative() } }));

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
  isBinFile?: boolean;
  storedName?: string;
  originalRelPath?: string;
  deletedAt?: string;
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
  setStatusBarAppearance?: (useDarkIcons: boolean) => void;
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
  setOrientationMode?: (mode: 'portrait' | 'landscape' | 'sensor_portrait' | 'sensor_landscape' | 'unspecified') => void;
}

interface AndroidFileBridge {
  deleteFile?: (filePath: string) => boolean;
  moveFile?: (srcPath: string, destPath: string) => boolean;
  isAllFilesAccessGranted?: () => boolean;
  requestAllFilesAccess?: () => void;
  getInitialExternalMedia?: () => string;
  getVideoThumbnail?: (filePath: string) => string;
  startMediaStoreScan?: (includeHidden: boolean, requestId: string) => void;
  consumeMediaStoreScanResult?: (requestId: string) => string;
  scanMediaStore?: (includeHidden: boolean) => string;
  getAppVersion?: () => string;
  downloadAndInstallUpdate?: (apkUrl: string, fileName: string) => void;
  updateMediaNotification?: (title: string, artist: string, isPlaying: boolean) => void;
}

interface AndroidMediaBridge {
  setPlayingState?: (isPlaying: boolean, videoWidth: number, videoHeight: number) => void;
  enterPiP?: () => void;
  updateMediaSession?: (title: string, artist: string, isPlaying: boolean, durationMs: number, positionMs: number, isAudio: boolean) => void;
  stopMediaSession?: () => void;
}

interface BunnyNativeBridge {
  isNative: () => boolean;
  getPlatform: () => string;
  convertFileSrc: (uri: string) => string;
  resolveNativeMediaFile: (file: { relPath?: string; uri?: string; name?: string }) => Promise<{
    ok: boolean;
    relPath?: string;
    uri?: string;
    url?: string;
    size?: number;
    mtime?: number;
  }>;
  checkStoragePermission: () => Promise<boolean>;
  requestStoragePermission: () => Promise<boolean>;
  openAppSettings: () => void;
  scanDeviceMedia: (opts?: {
    forcePermission?: boolean;
    skipPermissionRequest?: boolean;
    includeHidden?: boolean;
  }) => Promise<NativeScanResult>;
  deleteDeviceFile: (file: { relPath?: string; uri?: string }) => Promise<NativeDeleteResult>;
  moveToRecycleBin: (file: { relPath?: string; uri?: string; name?: string }) => Promise<NativeVaultMoveResult>;
  listRecycleBinMedia: () => Promise<NativeVaultListResult>;
  restoreFromRecycleBin: (file: { relPath?: string; name?: string; originalRelPath?: string }) => Promise<NativeVaultMoveResult>;
  deleteFromRecycleBin: (file: { relPath?: string; uri?: string; name?: string }) => Promise<NativeDeleteResult>;
  emptyRecycleBin: () => Promise<{ ok: boolean; deletedCount: number; error?: string }>;
  moveToPrivateVault: (file: { relPath?: string; uri?: string; name?: string }) => Promise<NativeVaultMoveResult>;
  listVaultMedia: () => Promise<NativeVaultListResult>;
  restoreFromPrivateVault: (file: { relPath?: string; name?: string; storedName?: string }) => Promise<NativeVaultMoveResult>;
  prepareVaultPlayback: (file: { relPath?: string; uri?: string; name?: string }) => Promise<{ ok: boolean; url?: string; error?: string }>;
  cleanupVaultPlaybackCache: () => Promise<void>;
  enterFullscreenImmersive: () => Promise<void>;
  exitFullscreenImmersive: () => Promise<void>;
  setStatusBarAppearance: (isLightTheme: boolean) => void;
  setScreenBrightness: (level01: number) => boolean;
  getScreenBrightness: () => number | null;
  resetScreenBrightness: () => void;
  setOrientationMode: (mode: 'portrait' | 'landscape' | 'sensor_portrait' | 'sensor_landscape' | 'unspecified') => void;
  setMediaPlayingState: (isPlaying: boolean, videoWidth: number, videoHeight: number) => void;
  enterNativePiP: () => boolean;
  updateNativeMediaSession: (opts: {
    title: string;
    artist?: string;
    isPlaying: boolean;
    durationMs?: number;
    positionMs?: number;
    isAudio?: boolean;
  }) => void;
  stopNativeMediaSession: () => void;
  getInitialExternalMedia: () => {
    uri: string;
    rawUri?: string;
    url?: string;
    title?: string;
    mimeType?: string;
    seq?: number;
  } | null;
  getVideoThumbnail: (filePath: string) => Promise<string | null>;
  appVersion: string;
  getAppVersion: () => string;
  downloadAndInstallUpdate: (apkUrl: string, fileName?: string) => boolean;
}

declare global {
  interface Window {
    __bunnyNative?: BunnyNativeBridge;
    __bunnyPlaybackActive?: boolean;
    BunnyImmersive?: BunnyImmersiveNative;
    BunnyPermissions?: BunnyPermissionsNative;
    AndroidBridge?: AndroidDeviceBridge;
    AndroidFileBridge?: AndroidFileBridge;
    AndroidMediaBridge?: AndroidMediaBridge;
  }
}

const BUILD_APP_VERSION = (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_APP_VERSION)
  ? String((import.meta as any).env.VITE_APP_VERSION).replace(/^v/i, '')
  : '3.0.0';
const VAULT_DIR = 'Documents/BunnyVault';
const LEGACY_VAULT_DIR = '.BunnyVault';
const VAULT_EXT = '.bvault';
const VAULT_PLAY_CACHE_DIR = 'bunny_vault_play';
const BIN_DIR = '.BunnyBin';
const BIN_META_KEY = 'bunny_bin_native_meta';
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

function isProtectedSpecialDir(dirName: string, name: string, relPath: string): boolean {
  const target = dirName.toLowerCase();
  const lowerName = (name || '').toLowerCase();
  const lowerPath = (relPath || '').toLowerCase();
  return (
    lowerName === target ||
    lowerPath === target ||
    lowerPath.startsWith(`${target}/`) ||
    lowerPath.includes(`/${target}/`) ||
    lowerPath.endsWith(`/${target}`)
  );
}

function stripVaultExt(fileName: string): string {
  if (!fileName) return '';
  return fileName.toLowerCase().endsWith(VAULT_EXT)
    ? fileName.slice(0, -VAULT_EXT.length)
    : fileName;
}

function ensureVaultExt(fileName: string): string {
  const clean = sanitizeFileName(stripVaultExt(fileName));
  return `${clean}${VAULT_EXT}`;
}

function isProtectedVaultPath(name: string, relPath: string): boolean {
  const lowerPath = (relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const vaultLower = VAULT_DIR.toLowerCase();
  if (
    lowerPath === vaultLower ||
    lowerPath.startsWith(`${vaultLower}/`) ||
    lowerPath.includes(`/${vaultLower}/`) ||
    lowerPath.endsWith(`/${vaultLower}`)
  ) {
    return true;
  }
  return isProtectedSpecialDir(LEGACY_VAULT_DIR, name, relPath);
}

function isProtectedBinPath(name: string, relPath: string): boolean {
  return isProtectedSpecialDir(BIN_DIR, name, relPath);
}

function isProtectedAppDir(name: string, relPath: string): boolean {
  return isProtectedVaultPath(name, relPath) || isProtectedBinPath(name, relPath);
}

function shouldSkipDir(name: string, relPath: string, includeHidden: boolean): boolean {
  if (!name) return true;
  // ALWAYS exclude .BunnyVault and .BunnyBin regardless of Show Hidden Files toggle
  if (isProtectedAppDir(name, relPath)) return true;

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

function normalizeExternalRelPath(rawRelPath?: string, rawUri?: string): string {
  const tryClean = (input: string): string => {
    if (!input) return '';
    let s = input.trim();
    if (!s) return '';
    // Strip Capacitor WebView HTTP prefix if ever passed
    s = s.replace(/^https?:\/\/localhost(?::\d+)?\/_capacitor_file_/i, '');
    // Strip file:// scheme
    s = s.replace(/^file:\/\//i, '');
    // Safely decode percent-encoding (e.g. %20 -> space)
    try {
      s = decodeURIComponent(s);
    } catch {
      // Keep raw string if malformed percent sequence
    }
    // Strip common Android external storage absolute prefixes
    s = s.replace(/^\/+storage\/emulated\/(?:0|legacy)\/?/i, '');
    s = s.replace(/^\/+sdcard\/?/i, '');
    s = s.replace(/^\/+mnt\/sdcard\/?/i, '');
    s = s.replace(/^\/+/, '');
    s = s.replace(/\/+/g, '/');
    return s;
  };

  const fromRel = tryClean(rawRelPath || '');
  if (fromRel && isSafeRelPath(fromRel)) return fromRel;

  const fromUri = tryClean(rawUri || '');
  if (fromUri && isSafeRelPath(fromUri)) return fromUri;

  return fromRel || fromUri;
}

function getBinMetaMap(): Record<string, { originalRelPath?: string; deletedAt?: string }> {
  try {
    const raw = localStorage.getItem(BIN_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function setBinMetaEntry(name: string, meta: { originalRelPath?: string; deletedAt?: string } | null): void {
  try {
    const map = getBinMetaMap();
    if (meta) map[name] = meta;
    else delete map[name];
    localStorage.setItem(BIN_META_KEY, JSON.stringify(map));
  } catch {}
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

async function ensureHiddenAppDir(dir: string): Promise<void> {
  await ensureDirectoryExists(dir);
  const nomediaPath = `${dir}/.nomedia`;
  if (!(await fileExistsInExternal(nomediaPath))) {
    try {
      await Filesystem.writeFile({
        directory: Directory.ExternalStorage,
        path: nomediaPath,
        data: '',
        encoding: Encoding.UTF8,
      });
    } catch (err) {
      console.warn(`[BunnyStorage] Could not create ${dir}/.nomedia:`, err);
    }
  }
}

async function resolveUniqueVaultTargetPath(dir: string, cleanMediaName: string): Promise<{ displayName: string; storedName: string; relPath: string }> {
  const cleanBase = sanitizeFileName(stripVaultExt(cleanMediaName));
  let storedName = ensureVaultExt(cleanBase);
  let candidate = `${dir}/${storedName}`;
  if (!(await fileExistsInExternal(candidate))) {
    return { displayName: cleanBase, storedName, relPath: candidate };
  }
  const suffixedBase = withTimestampSuffix(cleanBase);
  storedName = ensureVaultExt(suffixedBase);
  candidate = `${dir}/${storedName}`;
  return { displayName: suffixedBase, storedName, relPath: candidate };
}

async function migrateLegacyVaultIfPresent(): Promise<void> {
  try {
    const legacy = await Filesystem.readdir({
      directory: Directory.ExternalStorage,
      path: LEGACY_VAULT_DIR,
    });
    const entries = legacy.files || [];
    for (const entry of entries) {
      const name = entry.name || '';
      if (!name || name === '.nomedia' || entry.type === 'directory') continue;
      const fromPath = `${LEGACY_VAULT_DIR}/${name}`;
      const target = await resolveUniqueVaultTargetPath(VAULT_DIR, name);
      try {
        await moveFileExternal(fromPath, target.relPath);
      } catch (err) {
        console.warn('[BunnyVault] Legacy migration skipped for', name, err);
      }
    }
  } catch {
    // Legacy .BunnyVault does not exist — nothing to migrate
  }
}

async function ensureVaultDir(): Promise<void> {
  await ensureHiddenAppDir(VAULT_DIR);
}

async function ensureBinDir(): Promise<void> {
  await ensureHiddenAppDir(BIN_DIR);
}

function checkAndPromptAllFilesAccess(): boolean {
  try {
    const fb = window.AndroidFileBridge;
    if (!fb || typeof fb.isAllFilesAccessGranted !== 'function') return true;
    const granted = Boolean(fb.isAllFilesAccessGranted());
    if (!granted && typeof fb.requestAllFilesAccess === 'function') {
      fb.requestAllFilesAccess();
    }
    return granted;
  } catch {
    return true;
  }
}

async function deleteExternalFileRobust(rawRelPath?: string, rawUri?: string): Promise<NativeDeleteResult> {
  const cleanRel = normalizeExternalRelPath(rawRelPath, rawUri);
  let lastError = 'Unable to delete file from device storage.';

  // Primary path: native Java AndroidFileBridge (bypasses Scoped Storage on Android 11+ with MANAGE_EXTERNAL_STORAGE)
  try {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.deleteFile === 'function') {
      const target = cleanRel || rawRelPath || rawUri || '';
      if (target) {
        const ok = Boolean(window.AndroidFileBridge.deleteFile(target));
        if (ok) return { ok: true };
        if (typeof window.AndroidFileBridge.isAllFilesAccessGranted === 'function' && !window.AndroidFileBridge.isAllFilesAccessGranted()) {
          window.AndroidFileBridge.requestAllFilesAccess?.();
          return { ok: false, error: 'Enable "All files access" permission in Android Settings, then try again.' };
        }
      }
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  }

  if (cleanRel && isSafeRelPath(cleanRel)) {
    try {
      await Filesystem.deleteFile({ directory: Directory.ExternalStorage, path: cleanRel });
      return { ok: true };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Fallback with raw relPath (in case of unusual encoding)
  const rawRelTrim = (rawRelPath || '').replace(/^\/+/, '').trim();
  if (rawRelTrim && rawRelTrim !== cleanRel && isSafeRelPath(rawRelTrim)) {
    try {
      await Filesystem.deleteFile({ directory: Directory.ExternalStorage, path: rawRelTrim });
      return { ok: true };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Fallback with absolute file:// URI
  if (rawUri && rawUri.trim()) {
    const uriStr = rawUri.trim();
    try {
      await Filesystem.deleteFile({ path: uriStr });
      return { ok: true };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (!uriStr.startsWith('file://') && cleanRel) {
      try {
        await Filesystem.deleteFile({ path: `file:///storage/emulated/0/${cleanRel}` });
        return { ok: true };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  return { ok: false, error: lastError };
}

async function moveFileExternal(fromPath: string, toPath: string): Promise<void> {
  // Primary path: native Java AndroidFileBridge.moveFile (creates parent dirs, moves via File.renameTo / stream copy+delete, scans media)
  try {
    if (window.AndroidFileBridge && typeof window.AndroidFileBridge.moveFile === 'function') {
      const ok = Boolean(window.AndroidFileBridge.moveFile(fromPath, toPath));
      if (ok) return;
      if (typeof window.AndroidFileBridge.isAllFilesAccessGranted === 'function' && !window.AndroidFileBridge.isAllFilesAccessGranted()) {
        window.AndroidFileBridge.requestAllFilesAccess?.();
        throw new Error('Enable "All files access" permission in Android Settings, then try again.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('All files access')) {
      throw err;
    }
  }

  try {
    await Filesystem.rename({
      directory: Directory.ExternalStorage,
      from: fromPath,
      toDirectory: Directory.ExternalStorage,
      to: toPath,
    });
  } catch {
    try {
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
    } catch (fallbackErr) {
      checkAndPromptAllFilesAccess();
      throw fallbackErr;
    }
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
  out: NativeMediaFile[],
  yieldCounter: { count: number } = { count: 0 }
): Promise<boolean> {
  if (depth > MAX_SCAN_DEPTH) return false;
  if (relPath && isProtectedAppDir('', relPath)) return false;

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

    // Batched non-blocking yield every 15 entries so UI scrolling stays 60fps
    yieldCounter.count += 1;
    if (yieldCounter.count % 15 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }

    const name = entry.name || '';
    if (!name) continue;

    const childPath = relPath ? `${relPath}/${name}` : name;

    // Never expose .BunnyVault or .BunnyBin in normal scans
    if (isProtectedAppDir(name, childPath)) continue;

    if (entry.type === 'directory') {
      if (shouldSkipDir(name, childPath, includeHidden)) continue;
      await scanDirectory(childPath, depth + 1, includeHidden, seenDirs, seenUris, out, yieldCounter);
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

  resolveNativeMediaFile: async (file) => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false };
    }
    const cleanRel = normalizeExternalRelPath(file?.relPath, file?.uri);
    if (cleanRel && isSafeRelPath(cleanRel)) {
      try {
        const stat = await Filesystem.stat({
          directory: Directory.ExternalStorage,
          path: cleanRel,
        });
        let uri = stat?.uri || '';
        if (!uri) {
          try {
            const uriRes = await Filesystem.getUri({
              directory: Directory.ExternalStorage,
              path: cleanRel,
            });
            uri = uriRes?.uri || '';
          } catch {}
        }
        if (uri) {
          return {
            ok: true,
            relPath: cleanRel,
            uri,
            url: Capacitor.convertFileSrc(uri),
            size: typeof stat?.size === 'number' ? stat.size : 0,
            mtime: normalizeMtime(stat?.mtime),
          };
        }
      } catch {
        // File does not exist at cleanRel
      }
    }
    const rawUri = typeof file?.uri === 'string' ? file.uri.trim() : '';
    if (rawUri) {
      try {
        const stat = await Filesystem.stat({ path: rawUri });
        const uri = stat?.uri || rawUri;
        return {
          ok: true,
          relPath: cleanRel || undefined,
          uri,
          url: Capacitor.convertFileSrc(uri),
          size: typeof stat?.size === 'number' ? stat.size : 0,
          mtime: normalizeMtime(stat?.mtime),
        };
      } catch {
        // File does not exist at rawUri
      }
    }
    return { ok: false };
  },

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

      // Fast path: Native Android MediaStore ContentResolver query (completes ~1000+ files in <300ms off UI thread)
      const fb = window.AndroidFileBridge;
      if (fb && typeof fb.startMediaStoreScan === 'function' && typeof fb.consumeMediaStoreScanResult === 'function') {
        try {
          const reqId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const rawJson = await new Promise<string | null>((resolve) => {
            let settled = false;
            const cleanup = () => {
              window.removeEventListener('bunny-mediastore-scan-done', onDone as EventListener);
            };
            const onDone = (ev: CustomEvent<{ id?: string; ok?: boolean }>) => {
              if (!ev?.detail || ev.detail.id !== reqId || settled) return;
              settled = true;
              cleanup();
              try {
                resolve(fb.consumeMediaStoreScanResult ? fb.consumeMediaStoreScanResult(reqId) : null);
              } catch {
                resolve(null);
              }
            };
            window.addEventListener('bunny-mediastore-scan-done', onDone as EventListener);
            try {
              fb.startMediaStoreScan?.(includeHidden, reqId);
            } catch {
              if (!settled) {
                settled = true;
                cleanup();
                resolve(null);
              }
            }
            setTimeout(() => {
              if (!settled) {
                settled = true;
                cleanup();
                resolve(null);
              }
            }, 12000);
          });

          if (rawJson) {
            const parsed = JSON.parse(rawJson);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const fastFiles: NativeMediaFile[] = parsed
                .filter((row: any) => row && row.name && (row.uri || row.relPath))
                .map((row: any) => {
                  const uri = String(row.uri || `file:///storage/emulated/0/${row.relPath}`);
                  return {
                    name: String(row.name),
                    size: Number(row.size) || 0,
                    mtime: Number(row.mtime) || 0,
                    type: String(row.type || getMimeType(String(row.name)) || 'video/mp4'),
                    folder: String(row.folder || 'Internal Storage'),
                    relPath: String(row.relPath || ''),
                    uri,
                    url: Capacitor.convertFileSrc(uri),
                    isNativeFile: true,
                    isHidden: Boolean(row.isHidden),
                    handle: null,
                    file: null,
                  };
                });
              if (fastFiles.length > 0) {
                return { granted: true, files: fastFiles, scannedFolders: ['MediaStore'] };
              }
            }
          }
        } catch (msErr) {
          console.warn('[BunnyNative] MediaStore fast scan fallback to Filesystem:', msErr);
        }
      }

      const files: NativeMediaFile[] = [];
      const seenDirs = new Set<string>();
      const seenUris = new Set<string>();
      const scannedFolders: string[] = [];

      const scanYieldCounter = { count: 0 };
      const rootOk = await scanDirectory('', 0, includeHidden, seenDirs, seenUris, files, scanYieldCounter);
      if (rootOk) scannedFolders.push('Internal Storage');

      if (!rootOk || files.length === 0) {
        for (const folder of FALLBACK_ROOT_FOLDERS) {
          const ok = await scanDirectory(folder, 0, includeHidden, seenDirs, seenUris, files, scanYieldCounter);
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
    return deleteExternalFileRobust(relPath, uri);
  },

  moveToRecycleBin: async (file): Promise<NativeVaultMoveResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }
    const cleanFrom = normalizeExternalRelPath(file?.relPath, file?.uri);
    const fileName = sanitizeFileName(file?.name || cleanFrom || 'media.mp4');
    if (!cleanFrom || !isSafeRelPath(cleanFrom)) {
      return { ok: false, error: 'Invalid source file path' };
    }
    try {
      await ensureBinDir();
      const target = await resolveUniqueTargetPath(BIN_DIR, fileName);
      await moveFileExternal(cleanFrom, target.relPath);
      setBinMetaEntry(target.name, {
        originalRelPath: cleanFrom,
        deletedAt: new Date().toLocaleDateString(),
      });
      return { ok: true, name: target.name, path: target.relPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyBin] moveToRecycleBin failed:', msg);
      return { ok: false, error: msg };
    }
  },

  listRecycleBinMedia: async (): Promise<NativeVaultListResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, files: [], error: 'Not running on native Android' };
    }
    try {
      await ensureBinDir();
      const metaMap = getBinMetaMap();
      const res = await Filesystem.readdir({
        directory: Directory.ExternalStorage,
        path: BIN_DIR,
      });
      const files: NativeMediaFile[] = [];
      for (const entry of res.files || []) {
        const name = entry.name || '';
        if (!name || name === '.nomedia' || entry.type === 'directory') continue;
        const mime = getMimeType(name);
        if (!mime) continue;
        const childPath = `${BIN_DIR}/${name}`;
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
        const m = metaMap[name] || {};
        files.push({
          name,
          size: typeof entry.size === 'number' ? entry.size : 0,
          mtime: normalizeMtime(entry.mtime),
          type: mime,
          folder: 'Recycle Bin',
          relPath: childPath,
          uri,
          url: Capacitor.convertFileSrc(uri),
          isNativeFile: true,
          isHidden: true,
          isBinFile: true,
          originalRelPath: m.originalRelPath,
          deletedAt: m.deletedAt || (entry.mtime ? new Date(normalizeMtime(entry.mtime)).toLocaleDateString() : ''),
          handle: null,
          file: null,
        });
      }
      files.sort((a, b) => b.mtime - a.mtime);
      return { ok: true, files };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyBin] listRecycleBinMedia failed:', msg);
      return { ok: false, files: [], error: msg };
    }
  },

  restoreFromRecycleBin: async (file): Promise<NativeVaultMoveResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }
    const name = sanitizeFileName(file?.name || '');
    const fromPath = normalizeExternalRelPath(file?.relPath) || `${BIN_DIR}/${name}`;
    if (!isProtectedBinPath('', fromPath)) {
      return { ok: false, error: 'Invalid Recycle Bin file path' };
    }
    try {
      const meta = getBinMetaMap()[name];
      const origRel = normalizeExternalRelPath(file?.originalRelPath || meta?.originalRelPath);
      const lastSlash = origRel.lastIndexOf('/');
      const targetDir = lastSlash > 0 ? origRel.slice(0, lastSlash) : RESTORE_DIR;
      await ensureDirectoryExists(targetDir);
      const target = await resolveUniqueTargetPath(targetDir, name);
      await moveFileExternal(fromPath, target.relPath);
      setBinMetaEntry(name, null);
      return { ok: true, name: target.name, path: target.relPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyBin] restoreFromRecycleBin failed:', msg);
      return { ok: false, error: msg };
    }
  },

  deleteFromRecycleBin: async (file): Promise<NativeDeleteResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }
    const name = sanitizeFileName(file?.name || '');
    const fromPath = normalizeExternalRelPath(file?.relPath, file?.uri) || `${BIN_DIR}/${name}`;
    if (!isProtectedBinPath('', fromPath)) {
      return { ok: false, error: 'Invalid Recycle Bin file path' };
    }
    const res = await deleteExternalFileRobust(fromPath, file?.uri);
    if (res.ok && name) {
      setBinMetaEntry(name, null);
    }
    return res;
  },

  emptyRecycleBin: async (): Promise<{ ok: boolean; deletedCount: number; error?: string }> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, deletedCount: 0, error: 'Not running on native Android' };
    }
    try {
      await ensureBinDir();
      const res = await Filesystem.readdir({
        directory: Directory.ExternalStorage,
        path: BIN_DIR,
      });
      let deletedCount = 0;
      for (const entry of res.files || []) {
        const name = entry.name || '';
        if (!name || name === '.nomedia' || entry.type === 'directory') continue;
        const del = await deleteExternalFileRobust(`${BIN_DIR}/${name}`, entry.uri);
        if (del.ok) {
          deletedCount++;
          setBinMetaEntry(name, null);
        }
      }
      return { ok: true, deletedCount };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, deletedCount: 0, error: msg };
    }
  },

  moveToPrivateVault: async (file): Promise<NativeVaultMoveResult> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }

    const relPath = normalizeExternalRelPath(file?.relPath, file?.uri);
    const rawName = sanitizeFileName(file?.name || relPath || 'media.mp4');
    if (!relPath || !isSafeRelPath(relPath)) {
      return { ok: false, error: 'Invalid source file path' };
    }

    try {
      await ensureVaultDir();
      // Store inside Documents/BunnyVault/ with .bvault extension masking
      const target = await resolveUniqueVaultTargetPath(VAULT_DIR, rawName);
      await moveFileExternal(relPath, target.relPath);
      return { ok: true, name: target.displayName, path: target.relPath };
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
      await migrateLegacyVaultIfPresent();

      const res = await Filesystem.readdir({
        directory: Directory.ExternalStorage,
        path: VAULT_DIR,
      });

      const files: NativeMediaFile[] = [];
      for (const entry of res.files || []) {
        const storedName = entry.name || '';
        if (!storedName || storedName === '.nomedia' || entry.type === 'directory') continue;

        const displayName = stripVaultExt(storedName);
        const mime = getMimeType(displayName);
        if (!mime) continue;

        const childPath = `${VAULT_DIR}/${storedName}`;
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
          name: displayName,
          storedName,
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

    const storedHint = sanitizeFileName(file?.storedName || file?.name || '');
    const fromPath = normalizeExternalRelPath(file?.relPath) || `${VAULT_DIR}/${ensureVaultExt(storedHint)}`;
    if (!isProtectedVaultPath('', fromPath)) {
      return { ok: false, error: 'Invalid vault file path' };
    }

    // Strip .bvault extension cleanly when restoring to Movies/
    const cleanRestoreName = sanitizeFileName(stripVaultExt(file?.name || storedHint || 'media.mp4'));
    try {
      await ensureDirectoryExists(RESTORE_DIR);
      const target = await resolveUniqueTargetPath(RESTORE_DIR, cleanRestoreName);
      await moveFileExternal(fromPath, target.relPath);
      return { ok: true, name: target.name, path: target.relPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyVault] restoreFromPrivateVault failed:', msg);
      return { ok: false, error: msg };
    }
  },

  prepareVaultPlayback: async (file): Promise<{ ok: boolean; url?: string; error?: string }> => {
    if (!Capacitor.isNativePlatform()) {
      return { ok: false, error: 'Not running on native Android' };
    }
    const fromPath = normalizeExternalRelPath(file?.relPath);
    if (!fromPath || !isProtectedVaultPath('', fromPath)) {
      return { ok: false, error: 'Invalid vault file path' };
    }
    const cleanName = sanitizeFileName(stripVaultExt(file?.name || fromPath.split('/').pop() || 'media.mp4'));
    const cachePath = `${VAULT_PLAY_CACHE_DIR}/${cleanName}`;
    try {
      try {
        await Filesystem.mkdir({
          directory: Directory.Cache,
          path: VAULT_PLAY_CACHE_DIR,
          recursive: true,
        });
      } catch {}
      try {
        await Filesystem.deleteFile({
          directory: Directory.Cache,
          path: cachePath,
        });
      } catch {}
      await Filesystem.copy({
        directory: Directory.ExternalStorage,
        from: fromPath,
        toDirectory: Directory.Cache,
        to: cachePath,
      });
      const uriRes = await Filesystem.getUri({
        directory: Directory.Cache,
        path: cachePath,
      });
      if (!uriRes?.uri) return { ok: false, error: 'Could not resolve temporary playback URI' };
      return { ok: true, url: Capacitor.convertFileSrc(uriRes.uri) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[BunnyVault] prepareVaultPlayback failed:', msg);
      return { ok: false, error: msg };
    }
  },

  cleanupVaultPlaybackCache: async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await Filesystem.rmdir({
        directory: Directory.Cache,
        path: VAULT_PLAY_CACHE_DIR,
        recursive: true,
      });
    } catch {}
  },

  enterFullscreenImmersive: async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return;
    try { await StatusBar.setOverlaysWebView({ overlay: true }); } catch {}
    try { await StatusBar.hide(); } catch {}
    try { window.BunnyImmersive?.enterImmersive?.(); } catch {}
  },

  exitFullscreenImmersive: async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) return;
    const isLight = resolveInitialIsLightTheme();
    try { window.AndroidBridge?.setOrientationMode?.('sensor_portrait'); } catch {}
    try { window.BunnyImmersive?.setStatusBarAppearance?.(isLight); } catch {}
    try { window.BunnyImmersive?.exitImmersive?.(); } catch {}
    try { await StatusBar.setOverlaysWebView({ overlay: true }); } catch {}
    try { await StatusBar.setBackgroundColor({ color: '#00000000' }); } catch {}
    try { await StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark }); } catch {}
    try { await StatusBar.show(); } catch {}
  },

  setStatusBarAppearance: (isLightTheme: boolean): void => {
    if (!Capacitor.isNativePlatform()) return;
    const useDarkIcons = Boolean(isLightTheme);
    try { window.BunnyImmersive?.setStatusBarAppearance?.(useDarkIcons); } catch {}
    StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    StatusBar.setBackgroundColor({ color: '#00000000' }).catch(() => {});
    StatusBar.setStyle({ style: useDarkIcons ? Style.Light : Style.Dark }).catch(() => {});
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

  setOrientationMode: (mode: 'portrait' | 'landscape' | 'sensor_portrait' | 'sensor_landscape' | 'unspecified'): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      window.AndroidBridge?.setOrientationMode?.(mode);
    } catch {}
  },

  setMediaPlayingState: (isPlaying: boolean, videoWidth: number, videoHeight: number): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const w = Math.max(0, Math.round(Number(videoWidth) || 0));
      const h = Math.max(0, Math.round(Number(videoHeight) || 0));
      window.AndroidMediaBridge?.setPlayingState?.(Boolean(isPlaying), w, h);
    } catch {}
  },

  enterNativePiP: (): boolean => {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      if (window.AndroidMediaBridge && typeof window.AndroidMediaBridge.enterPiP === 'function') {
        window.AndroidMediaBridge.enterPiP();
        return true;
      }
    } catch {}
    return false;
  },

  updateNativeMediaSession: (opts): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      if (window.AndroidMediaBridge && typeof window.AndroidMediaBridge.updateMediaSession === 'function') {
        const dur = Number.isFinite(opts.durationMs) ? Math.max(0, Math.round(opts.durationMs || 0)) : 0;
        const pos = Number.isFinite(opts.positionMs) ? Math.max(0, Math.round(opts.positionMs || 0)) : 0;
        window.AndroidMediaBridge.updateMediaSession(
          opts.title || 'Bunny Player',
          opts.artist || 'Bunny Player',
          Boolean(opts.isPlaying),
          dur,
          pos,
          Boolean(opts.isAudio)
        );
      }
    } catch {}
  },

  stopNativeMediaSession: (): void => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      window.AndroidMediaBridge?.stopMediaSession?.();
    } catch {}
  },

  getInitialExternalMedia: () => {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      const raw = window.AndroidFileBridge?.getInitialExternalMedia?.();
      if (!raw || !String(raw).trim()) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.uri) return null;
      const uri = String(parsed.uri);
      const url = /^https?:/i.test(uri) ? uri : Capacitor.convertFileSrc(uri);
      return {
        uri,
        rawUri: parsed.rawUri ? String(parsed.rawUri) : undefined,
        url,
        title: parsed.title ? String(parsed.title) : undefined,
        mimeType: parsed.mimeType ? String(parsed.mimeType) : undefined,
        seq: typeof parsed.seq === 'number' ? parsed.seq : undefined,
      };
    } catch {
      return null;
    }
  },

  getVideoThumbnail: async (filePath: string): Promise<string | null> => {
    if (!Capacitor.isNativePlatform() || !filePath) return null;
    try {
      const fn = window.AndroidFileBridge?.getVideoThumbnail;
      if (typeof fn !== 'function') return null;
      const thumbPath = fn.call(window.AndroidFileBridge, filePath);
      if (!thumbPath || !String(thumbPath).trim()) return null;
      const trimmed = String(thumbPath).trim();
      return /^https?:/i.test(trimmed) ? trimmed : Capacitor.convertFileSrc(trimmed);
    } catch {
      return null;
    }
  },

  appVersion: BUILD_APP_VERSION,

  getAppVersion: (): string => {
    try {
      if (Capacitor.isNativePlatform() && window.AndroidFileBridge && typeof window.AndroidFileBridge.getAppVersion === 'function') {
        const nativeVer = window.AndroidFileBridge.getAppVersion();
        if (nativeVer && String(nativeVer).trim()) {
          return String(nativeVer).trim().replace(/^v/i, '');
        }
      }
    } catch {}
    return BUILD_APP_VERSION;
  },

  downloadAndInstallUpdate: (apkUrl: string, fileName = 'Bunny-Player-update.apk'): boolean => {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      if (window.AndroidFileBridge && typeof window.AndroidFileBridge.downloadAndInstallUpdate === 'function') {
        window.AndroidFileBridge.downloadAndInstallUpdate(apkUrl, fileName);
        return true;
      }
    } catch {}
    return false;
  },
};

function resolveInitialIsLightTheme(): boolean {
  try {
    if (typeof document !== 'undefined' && document.body) {
      if (document.body.classList.contains('theme-light')) return true;
      if (document.body.classList.contains('theme-dark')) return false;
    }
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('bunny_theme_mode') : null;
    if (stored === 'dark') return false;
    if (stored === 'system' && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  } catch {
    return true;
  }
}

if (Capacitor.isNativePlatform()) {
  const initialIsLight = resolveInitialIsLightTheme();
  try { window.BunnyImmersive?.setStatusBarAppearance?.(initialIsLight); } catch {}
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  StatusBar.setBackgroundColor({ color: '#00000000' }).catch(() => {});
  StatusBar.setStyle({ style: initialIsLight ? Style.Light : Style.Dark }).catch(() => {});
}

window.__bunnyNative = bridge;
window.dispatchEvent(new CustomEvent('bunny-native-ready', { detail: { native: bridge.isNative() } }));

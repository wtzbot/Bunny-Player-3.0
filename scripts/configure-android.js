#!/usr/bin/env node
/**
 * Configures the generated Capacitor Android project:
 * - AndroidManifest.xml (storage permissions, PiP, MediaPlaybackService, FileProvider, singleTask, VIEW/SEND intent-filters)
 * - android/app/src/main/res/xml/file_paths.xml
 * - MediaPlaybackService.java & MainActivity.java
 * - android/app/src/main/res/values/styles.xml
 * - Optional (--gradle): android/app/build.gradle versioning, signingConfigs.bunnyFixed, and androidx.media:media
 */

import fs from "fs";
import path from "path";

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function configureManifest(rootDir) {
  const manifestPath = path.join(rootDir, "android/app/src/main/AndroidManifest.xml");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }

  let xml = fs.readFileSync(manifestPath, "utf8");

  const perms = [
    "android.permission.READ_MEDIA_VIDEO",
    "android.permission.READ_MEDIA_AUDIO",
    "android.permission.READ_EXTERNAL_STORAGE",
    "android.permission.WRITE_EXTERNAL_STORAGE",
    "android.permission.MANAGE_EXTERNAL_STORAGE",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.REQUEST_INSTALL_PACKAGES"
  ];

  for (const perm of perms) {
    if (!xml.includes(perm)) {
      const tag = `    <uses-permission android:name="${perm}" />`;
      if (xml.includes("</manifest>")) {
        xml = xml.replace("</manifest>", `${tag}\n</manifest>`);
      }
    }
  }

  if (!xml.includes("android:requestLegacyExternalStorage")) {
    xml = xml.replace(
      "<application",
      '<application\n        android:requestLegacyExternalStorage="true"'
    );
  }
  if (!xml.includes("android:hardwareAccelerated")) {
    xml = xml.replace(
      "<application",
      '<application\n        android:hardwareAccelerated="true"'
    );
  }

  // Enable Picture-in-Picture & required configChanges on MainActivity
  const actRegex = /<activity\b([^>]*?android:name="[^"]*MainActivity"[^>]*?)>/s;
  xml = xml.replace(actRegex, (_match, attrs) => {
    let updated = attrs;
    if (!updated.includes("android:supportsPictureInPicture")) {
      updated += `\n            android:supportsPictureInPicture="true"`;
    } else {
      updated = updated.replace(
        /android:supportsPictureInPicture="[^"]*"/,
        'android:supportsPictureInPicture="true"'
      );
    }

    const requiredCfg = ["screenSize", "smallestScreenSize", "screenLayout", "orientation"];
    if (/android:configChanges="([^"]*)"/.test(updated)) {
      updated = updated.replace(/android:configChanges="([^"]*)"/, (_m, val) => {
        const parts = val.split("|").map((s) => s.trim()).filter(Boolean);
        for (const req of requiredCfg) {
          if (!parts.includes(req)) parts.push(req);
        }
        return `android:configChanges="${parts.join("|")}"`;
      });
    } else {
      updated += `\n            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|locale|uiMode"`;
    }
    return `<activity${updated}>`;
  });

  // Register MediaPlaybackService for Lock Screen & Notification Shade controls
  if (!xml.includes("com.bunnyplayer.proengine2026.MediaPlaybackService") && !xml.includes(".MediaPlaybackService")) {
    const serviceTag =
      '        <service\n' +
      '            android:name=".MediaPlaybackService"\n' +
      '            android:enabled="true"\n' +
      '            android:exported="false"\n' +
      '            android:foregroundServiceType="mediaPlayback" />\n' +
      '    </application>';
    xml = xml.replace("</application>", serviceTag);
  }

  // Ensure FileProvider is registered for OTA APK installation
  if (!xml.includes("androidx.core.content.FileProvider")) {
    const providerTag =
      '        <provider\n' +
      '            android:name="androidx.core.content.FileProvider"\n' +
      '            android:authorities="${applicationId}.fileprovider"\n' +
      '            android:exported="false"\n' +
      '            android:grantUriPermissions="true">\n' +
      '            <meta-data\n' +
      '                android:name="android.support.FILE_PROVIDER_PATHS"\n' +
      '                android:resource="@xml/file_paths" />\n' +
      '        </provider>\n' +
      '    </application>';
    xml = xml.replace("</application>", providerTag);
  }

  // Ensure MainActivity uses singleTask and registers VIEW/SEND intent-filters for video/* and audio/*
  const actBlockRegex = /<activity\b([^>]*?android:name="[^"]*MainActivity"[^>]*?)>([\s\S]*?)<\/activity>/;
  xml = xml.replace(actBlockRegex, (_match, attrs, body) => {
    let updatedAttrs = attrs;
    if (!/android:launchMode=/.test(updatedAttrs)) {
      updatedAttrs += `\n            android:launchMode="singleTask"`;
    }
    let updatedBody = body;
    if (!updatedBody.includes("android.intent.action.SEND")) {
      const intentFilters = [
        "",
        "        <intent-filter>",
        '            <action android:name="android.intent.action.VIEW" />',
        '            <category android:name="android.intent.category.DEFAULT" />',
        '            <category android:name="android.intent.category.BROWSABLE" />',
        '            <data android:scheme="file" />',
        '            <data android:scheme="content" />',
        '            <data android:mimeType="video/*" />',
        '            <data android:mimeType="audio/*" />',
        "        </intent-filter>",
        "        <intent-filter>",
        '            <action android:name="android.intent.action.SEND" />',
        '            <category android:name="android.intent.category.DEFAULT" />',
        '            <data android:mimeType="video/*" />',
        '            <data android:mimeType="audio/*" />',
        "        </intent-filter>",
        ""
      ].join("\n");
      updatedBody += intentFilters;
    }
    return `<activity${updatedAttrs}>${updatedBody}</activity>`;
  });

  fs.writeFileSync(manifestPath, xml, "utf8");
  console.log("Updated AndroidManifest.xml successfully.");
}

function writeFilePathsXml(rootDir) {
  const xmlDir = path.join(rootDir, "android/app/src/main/res/xml");
  ensureDir(xmlDir);
  const content = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<paths xmlns:android="http://schemas.android.com/apk/res/android">',
    '    <cache-path name="apk_cache" path="." />',
    '    <external-cache-path name="external_apk_cache" path="." />',
    '    <external-path name="external_files" path="." />',
    "</paths>",
    ""
  ].join("\n");
  fs.writeFileSync(path.join(xmlDir, "file_paths.xml"), content, "utf8");
}

function writeJavaSources(rootDir) {
  const javaDir = path.join(rootDir, "android/app/src/main/java/com/bunnyplayer/proengine2026");
  ensureDir(javaDir);

  const mediaPlaybackServiceJava = `package com.bunnyplayer.proengine2026;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import java.lang.ref.WeakReference;

public class MediaPlaybackService extends Service {
    public static final String CHANNEL_ID = "bunny_media_playback";
    public static final int NOTIFICATION_ID = 4209;

    public static final String ACTION_UPDATE = "com.bunnyplayer.proengine2026.action.UPDATE";
    public static final String ACTION_PLAY = "com.bunnyplayer.proengine2026.action.PLAY";
    public static final String ACTION_PAUSE = "com.bunnyplayer.proengine2026.action.PAUSE";
    public static final String ACTION_TOGGLE = "com.bunnyplayer.proengine2026.action.TOGGLE";
    public static final String ACTION_PREV = "com.bunnyplayer.proengine2026.action.PREV";
    public static final String ACTION_NEXT = "com.bunnyplayer.proengine2026.action.NEXT";
    public static final String ACTION_SEEK_BACK = "com.bunnyplayer.proengine2026.action.SEEK_BACK";
    public static final String ACTION_SEEK_FWD = "com.bunnyplayer.proengine2026.action.SEEK_FWD";
    public static final String ACTION_STOP = "com.bunnyplayer.proengine2026.action.STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION = "durationMs";
    public static final String EXTRA_POSITION = "positionMs";

    public interface MediaCommandListener {
        void onMediaCommand(String action, long positionMs);
    }

    private static volatile WeakReference<MediaCommandListener> commandListenerRef;

    public static void setCommandListener(MediaCommandListener listener) {
        commandListenerRef = listener != null ? new WeakReference<>(listener) : null;
    }

    private static void dispatchCommand(String action, long positionMs) {
        WeakReference<MediaCommandListener> ref = commandListenerRef;
        if (ref != null) {
            MediaCommandListener listener = ref.get();
            if (listener != null) {
                listener.onMediaCommand(action, positionMs);
            }
        }
    }

    private MediaSessionCompat mediaSession;
    private Bitmap largeIcon;
    private String currentTitle = "Bunny Player";
    private String currentArtist = "Media Library";
    private boolean currentPlaying = false;
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        Bitmap rawIcon = null;
        try {
            rawIcon = BitmapFactory.decodeResource(getResources(), R.drawable.bunny_media_artwork);
        } catch (Exception ignored) {
            rawIcon = null;
        }
        if (rawIcon == null) {
            try {
                rawIcon = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
            } catch (Exception ignored) {
                rawIcon = null;
            }
        }
        if (rawIcon == null) {
            try {
                rawIcon = BitmapFactory.decodeResource(getResources(), getApplicationInfo().icon);
            } catch (Exception ignored) {}
        }
        largeIcon = buildWideMediaArtwork(rawIcon);
        if (rawIcon != null && rawIcon != largeIcon && !rawIcon.isRecycled()) {
            try { rawIcon.recycle(); } catch (Exception ignored) {}
        }

        mediaSession = new MediaSessionCompat(this, "BunnyPlayerMediaSession");
        mediaSession.setFlags(
            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
            | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                dispatchCommand("play", -1L);
            }

            @Override
            public void onPause() {
                dispatchCommand("pause", -1L);
            }

            @Override
            public void onSkipToPrevious() {
                dispatchCommand("prev", -1L);
            }

            @Override
            public void onSkipToNext() {
                dispatchCommand("next", -1L);
            }

            @Override
            public void onRewind() {
                dispatchCommand("seekback", -1L);
            }

            @Override
            public void onFastForward() {
                dispatchCommand("seekfwd", -1L);
            }

            @Override
            public void onSeekTo(long pos) {
                currentPositionMs = Math.max(0L, pos);
                dispatchCommand("seekto", currentPositionMs);
                updatePlaybackState();
            }

            @Override
            public void onStop() {
                dispatchCommand("stop", -1L);
                stopServiceCleanly();
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (action == null) return START_NOT_STICKY;

        switch (action) {
            case ACTION_UPDATE:
                String t = intent.getStringExtra(EXTRA_TITLE);
                String a = intent.getStringExtra(EXTRA_ARTIST);
                if (t != null && !t.isEmpty()) currentTitle = t;
                if (a != null && !a.isEmpty()) currentArtist = a;
                currentPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
                currentDurationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION, 0L));
                currentPositionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION, 0L));
                updateMetadata();
                updatePlaybackState();
                showMediaNotification();
                break;
            case ACTION_PLAY:
                dispatchCommand("play", -1L);
                break;
            case ACTION_PAUSE:
                dispatchCommand("pause", -1L);
                break;
            case ACTION_TOGGLE:
                dispatchCommand(currentPlaying ? "pause" : "play", -1L);
                break;
            case ACTION_PREV:
                dispatchCommand("prev", -1L);
                break;
            case ACTION_NEXT:
                dispatchCommand("next", -1L);
                break;
            case ACTION_SEEK_BACK:
                dispatchCommand("seekback", -1L);
                break;
            case ACTION_SEEK_FWD:
                dispatchCommand("seekfwd", -1L);
                break;
            case ACTION_STOP:
                dispatchCommand("stop", -1L);
                stopServiceCleanly();
                break;
            default:
                break;
        }
        return START_NOT_STICKY;
    }

    /**
     * Renders the Bunny Player Logo scaled to ~47% visual height (58% square tile height)
     * centered inside a wide 1024x512 dark-crimson radial gradient canvas so ears and glow
     * are never cropped on Android Lock Screen or Notification media cards.
     */
    private Bitmap buildWideMediaArtwork(Bitmap source) {
        final int canvasW = 1024;
        final int canvasH = 512;
        try {
            Bitmap wide = Bitmap.createBitmap(canvasW, canvasH, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(wide);

            Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
            RadialGradient gradient = new RadialGradient(
                canvasW / 2f,
                canvasH / 2f,
                canvasW * 0.52f,
                new int[] { 0xFF5C0617, 0xFF200208, 0xFF060002 },
                new float[] { 0.0f, 0.56f, 1.0f },
                Shader.TileMode.CLAMP
            );
            bgPaint.setShader(gradient);
            canvas.drawRect(0f, 0f, canvasW, canvasH, bgPaint);

            if (source != null && !source.isRecycled() && source.getWidth() > 0 && source.getHeight() > 0) {
                // Target ~58% of canvasH for the square artwork container so the inner Bunny logo (~81% height) sits at ~47% of 512px
                float maxH = canvasH * 0.58f;
                float maxW = canvasW * 0.42f;
                float srcW = source.getWidth();
                float srcH = source.getHeight();
                float scale = Math.min(maxW / srcW, maxH / srcH);
                float drawW = srcW * scale;
                float drawH = srcH * scale;
                float left = (canvasW - drawW) / 2f;
                float top = (canvasH - drawH) / 2f;

                Paint logoPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                logoPaint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SCREEN));
                canvas.drawBitmap(source, null, new RectF(left, top, left + drawW, top + drawH), logoPaint);
            }
            return wide;
        } catch (Exception ignored) {
            return source;
        }
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        MediaMetadataCompat.Builder mb = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "Bunny Player");
        if (currentDurationMs > 0L) {
            mb.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs);
        }
        if (largeIcon != null) {
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, largeIcon);
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, largeIcon);
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, largeIcon);
        }
        mediaSession.setMetadata(mb.build());
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        int state = currentPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_REWIND
            | PlaybackStateCompat.ACTION_FAST_FORWARD
            | PlaybackStateCompat.ACTION_STOP;
        PlaybackStateCompat pb = new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(state, currentPositionMs, currentPlaying ? 1.0f : 0.0f)
            .build();
        mediaSession.setPlaybackState(pb);
    }

    private PendingIntent buildServiceActionIntent(String action, int reqCode) {
        Intent i = new Intent(this, MediaPlaybackService.class);
        i.setAction(action);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, reqCode, i, piFlags);
    }

    private PendingIntent buildOpenAppIntent() {
        Intent i = new Intent(this, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, 100, i, piFlags);
    }

    private void showMediaNotification() {
        int smallIcon = R.drawable.ic_bunny_notification;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSmallIcon(smallIcon)
            .setLargeIcon(largeIcon)
            .setColor(0xFFFF1E42)
            .setColorized(true)
            .setContentIntent(buildOpenAppIntent())
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setOngoing(currentPlaying)
            .setShowWhen(false)
            .addAction(
                android.R.drawable.ic_media_previous,
                "Previous",
                buildServiceActionIntent(ACTION_PREV, 101)
            )
            .addAction(
                currentPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                currentPlaying ? "Pause" : "Play",
                buildServiceActionIntent(ACTION_TOGGLE, 102)
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "Next",
                buildServiceActionIntent(ACTION_NEXT, 103)
            )
            .setStyle(
                new MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .setDeleteIntent(buildServiceActionIntent(ACTION_STOP, 104));

        Notification notification = builder.build();
        try {
            if (currentPlaying) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_DETACH);
                } else {
                    stopForeground(false);
                }
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, notification);
            } catch (Exception ignored2) {}
        }
    }

    private void stopServiceCleanly() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
        } catch (Exception ignored) {}
        stopSelf();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Bunny Player Media Controls",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Playback controls for Bunny Player on lock screen and notification shade");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

  const mainActivityJava = `package com.bunnyplayer.proengine2026;

import android.Manifest;
import android.app.PictureInPictureParams;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.media.MediaScannerConnection;
import android.media.ThumbnailUtils;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Rational;
import android.util.Size;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends BridgeActivity implements MediaPlaybackService.MediaCommandListener {
    private static final int MEDIA_PERMISSION_REQUEST_CODE = 4201;
    private static final int NOTIF_PERMISSION_REQUEST_CODE = 4202;
    private static final String PREFS_NAME = "bunny_player_prefs";
    private static final String KEY_ASKED_ALL_FILES = "asked_all_files_access";
    private static final String KEY_ASKED_NOTIF = "asked_post_notifications";
    private volatile boolean isImmersiveActive = false;
    private volatile boolean lightStatusBarIcons = true;
    private volatile boolean permissionPromptedThisSession = false;
    private volatile boolean mediaIsPlaying = false;
    private volatile boolean mediaIsAudio = false;
    private volatile int mediaVideoWidth = 16;
    private volatile int mediaVideoHeight = 9;
    private volatile boolean apkDownloadInProgress = false;
    private volatile File pendingApkInstallFile = null;
    private volatile String pendingExternalMediaJson = null;
    private volatile long externalMediaSeq = 0L;
    private final ConcurrentHashMap<String, String> pendingScanResults = new ConcurrentHashMap<>();
    private static final Set<String> VIDEO_EXTS = new HashSet<>(Arrays.asList(
        "mp4", "mkv", "webm", "mov", "m4v", "ts", "m2ts", "avi", "3gp", "ogv", "flv", "wmv", "mpeg", "mpg"
    ));
    private static final Set<String> AUDIO_EXTS = new HashSet<>(Arrays.asList(
        "mp3", "wav", "m4a", "flac", "ogg", "aac", "opus", "weba"
    ));

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        applyEdgeToEdgeSystemBars();

        MediaPlaybackService.setCommandListener(this);

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new ImmersiveBridge(), "BunnyImmersive");
            this.bridge.getWebView().addJavascriptInterface(new PermissionsBridge(), "BunnyPermissions");
            this.bridge.getWebView().addJavascriptInterface(new DeviceBridge(), "AndroidBridge");
            this.bridge.getWebView().addJavascriptInterface(new AndroidFileBridge(), "AndroidFileBridge");
            this.bridge.getWebView().addJavascriptInterface(new AndroidMediaBridge(), "AndroidMediaBridge");
        }

        handleIncomingMediaIntent(getIntent());
        checkAndRequestMediaPermissionsOnLaunch();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingMediaIntent(intent);
    }

    private void handleIncomingMediaIntent(final Intent intent) {
        if (intent == null) return;
        final String action = intent.getAction();
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_SEND.equals(action)) return;

        final Uri rawUri = Intent.ACTION_VIEW.equals(action)
            ? intent.getData()
            : intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (rawUri == null) return;

        final String intentMime = intent.getType();
        final String subjectExtra = intent.getStringExtra(Intent.EXTRA_SUBJECT);

        new Thread(() -> {
            try {
                String mimeType = null;
                try {
                    mimeType = getContentResolver().getType(rawUri);
                } catch (Exception ignored) {}
                if ((mimeType == null || mimeType.isEmpty()) && intentMime != null) {
                    mimeType = intentMime;
                }

                String displayName = null;
                String resolvedDataPath = null;
                String scheme = rawUri.getScheme();

                if ("file".equalsIgnoreCase(scheme)) {
                    String p = rawUri.getPath();
                    if (p != null && !p.isEmpty()) {
                        File f = new File(p);
                        displayName = f.getName();
                        if (f.exists() && f.canRead()) {
                            resolvedDataPath = f.getAbsolutePath();
                        }
                    }
                } else if ("content".equalsIgnoreCase(scheme)) {
                    Cursor c = null;
                    try {
                        c = getContentResolver().query(
                            rawUri,
                            new String[] { OpenableColumns.DISPLAY_NAME },
                            null,
                            null,
                            null
                        );
                        if (c != null && c.moveToFirst()) {
                            int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                            if (idx >= 0) displayName = c.getString(idx);
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (c != null) try { c.close(); } catch (Exception ignored) {}
                    }

                    Cursor dc = null;
                    try {
                        dc = getContentResolver().query(
                            rawUri,
                            new String[] { MediaStore.MediaColumns.DATA },
                            null,
                            null,
                            null
                        );
                        if (dc != null && dc.moveToFirst()) {
                            int idx = dc.getColumnIndex(MediaStore.MediaColumns.DATA);
                            if (idx >= 0) {
                                String p = dc.getString(idx);
                                if (p != null && !p.isEmpty()) {
                                    File f = new File(p);
                                    if (f.exists() && f.canRead()) {
                                        resolvedDataPath = f.getAbsolutePath();
                                    }
                                }
                            }
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (dc != null) try { dc.close(); } catch (Exception ignored) {}
                    }
                }

                if (displayName == null || displayName.trim().isEmpty()) {
                    String lastSeg = rawUri.getLastPathSegment();
                    if (lastSeg != null && !lastSeg.trim().isEmpty()) {
                        int slash = lastSeg.lastIndexOf('/');
                        displayName = slash >= 0 ? lastSeg.substring(slash + 1) : lastSeg;
                    }
                }
                if ((displayName == null || displayName.trim().isEmpty()) && subjectExtra != null && !subjectExtra.trim().isEmpty()) {
                    displayName = subjectExtra.trim();
                }
                if (displayName == null || displayName.trim().isEmpty()) {
                    displayName = "External Media";
                }

                String playableUri = null;
                if (resolvedDataPath != null) {
                    playableUri = "file://" + resolvedDataPath;
                } else if ("content".equalsIgnoreCase(scheme)) {
                    File extCacheDir = new File(getCacheDir(), "bunny_external_open");
                    if (!extCacheDir.exists()) extCacheDir.mkdirs();
                    File[] oldFiles = extCacheDir.listFiles();
                    if (oldFiles != null) {
                        for (File old : oldFiles) {
                            if (old != null && old.isFile()) {
                                try { old.delete(); } catch (Exception ignored) {}
                            }
                        }
                    }
                    String safeName = displayName.replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (!safeName.contains(".") && mimeType != null) {
                        String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
                        if (ext != null && !ext.isEmpty()) {
                            safeName = safeName + "." + ext;
                            if (!displayName.contains(".")) displayName = displayName + "." + ext;
                        }
                    }
                    if (!safeName.contains(".")) safeName = safeName + ".mp4";
                    File cachedFile = new File(extCacheDir, safeName);
                    InputStream in = null;
                    OutputStream out = null;
                    try {
                        in = getContentResolver().openInputStream(rawUri);
                        if (in != null) {
                            out = new FileOutputStream(cachedFile);
                            byte[] buf = new byte[65536];
                            int len;
                            while ((len = in.read(buf)) > 0) {
                                out.write(buf, 0, len);
                            }
                            out.flush();
                            if (cachedFile.exists() && cachedFile.length() > 0) {
                                playableUri = "file://" + cachedFile.getAbsolutePath();
                            }
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (in != null) try { in.close(); } catch (Exception ignored) {}
                        if (out != null) try { out.close(); } catch (Exception ignored) {}
                    }
                }

                if (playableUri == null) {
                    playableUri = rawUri.toString();
                }

                long seq = ++externalMediaSeq;
                JSONObject obj = new JSONObject();
                obj.put("uri", playableUri);
                obj.put("rawUri", rawUri.toString());
                obj.put("title", displayName);
                obj.put("mimeType", mimeType != null ? mimeType : "");
                obj.put("seq", seq);
                final String jsonStr = obj.toString();
                pendingExternalMediaJson = jsonStr;

                runOnUiThread(() -> {
                    if (MainActivity.this.bridge != null && MainActivity.this.bridge.getWebView() != null) {
                        String js = "window.dispatchEvent(new CustomEvent('external-media-open', { detail: " + jsonStr + " }));";
                        MainActivity.this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                });
            } catch (Exception ignored) {}
        }).start();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (!permissionPromptedThisSession && !hasAllMediaPermissions()) {
            checkAndRequestMediaPermissionsOnLaunch();
        } else if (hasAnyMediaPermission() && this.bridge != null && this.bridge.getWebView() != null) {
            notifyPermissionResult(true, false);
        }
        if (pendingApkInstallFile != null && pendingApkInstallFile.exists()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                File apk = pendingApkInstallFile;
                pendingApkInstallFile = null;
                launchApkInstaller(apk);
            }
        }
    }

    private String[] getRequiredMediaPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return new String[] {
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO
            };
        }
        return new String[] {
            Manifest.permission.READ_EXTERNAL_STORAGE,
            Manifest.permission.WRITE_EXTERNAL_STORAGE
        };
    }

    private boolean hasAllMediaPermissions() {
        for (String perm : getRequiredMediaPermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    private boolean hasAnyMediaPermission() {
        for (String perm : getRequiredMediaPermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED) {
                return true;
            }
        }
        return false;
    }

    private void checkAndRequestMediaPermissionsOnLaunch() {
        if (permissionPromptedThisSession) return;
        if (hasAllMediaPermissions()) {
            notifyPermissionResult(true, false);
            promptAllFilesAccessOnceIfNeeded();
            return;
        }
        permissionPromptedThisSession = true;
        requestMissingMediaPermissions();
    }

    private void promptAllFilesAccessOnceIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        if (Environment.isExternalStorageManager()) return;
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ASKED_ALL_FILES, false)) return;
        prefs.edit().putBoolean(KEY_ASKED_ALL_FILES, true).apply();
        openAllFilesAccessSettings();
    }

    private void openAllFilesAccessSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception ignored) {}
            }
        });
    }

    private void requestMissingMediaPermissions() {
        List<String> missing = new ArrayList<>();
        for (String perm : getRequiredMediaPermissions()) {
            if (ContextCompat.checkSelfPermission(this, perm) != PackageManager.PERMISSION_GRANTED) {
                missing.add(perm);
            }
        }
        if (missing.isEmpty()) {
            notifyPermissionResult(true, false);
            return;
        }
        ActivityCompat.requestPermissions(
            this,
            missing.toArray(new String[0]),
            MEDIA_PERMISSION_REQUEST_CODE
        );
    }

    private void notifyPermissionResult(final boolean granted, final boolean permanentlyDenied) {
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String js = "window.dispatchEvent(new CustomEvent('bunny-permissions-result', { detail: { granted: "
                    + granted + ", permanentlyDenied: " + permanentlyDenied + " } }));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MEDIA_PERMISSION_REQUEST_CODE) {
            boolean anyGranted = hasAnyMediaPermission();
            if (!anyGranted) {
                for (int result : grantResults) {
                    if (result == PackageManager.PERMISSION_GRANTED) {
                        anyGranted = true;
                        break;
                    }
                }
            }
            boolean permanentlyDenied = false;
            if (!anyGranted && permissions.length > 0) {
                boolean canShowRationale = false;
                for (String perm : permissions) {
                    if (ActivityCompat.shouldShowRequestPermissionRationale(this, perm)) {
                        canShowRationale = true;
                        break;
                    }
                }
                permanentlyDenied = !canShowRationale;
            }
            notifyPermissionResult(anyGranted, permanentlyDenied);
            if (anyGranted) {
                promptAllFilesAccessOnceIfNeeded();
            }
        }
    }

    private void applyImmersiveFlags() {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
            View decorView = getWindow().getDecorView();
            decorView.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        });
    }

    private void applyEdgeToEdgeSystemBars() {
        runOnUiThread(() -> {
            try {
                WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    getWindow().setAttributes(lp);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                    getWindow().setStatusBarColor(Color.TRANSPARENT);
                    getWindow().setNavigationBarColor(Color.TRANSPARENT);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    getWindow().setStatusBarContrastEnforced(false);
                    getWindow().setNavigationBarContrastEnforced(false);
                }
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(lightStatusBarIcons);
                    controller.setAppearanceLightNavigationBars(lightStatusBarIcons);
                }
            } catch (Exception ignored) {}
        });
    }

    private void clearImmersiveFlags() {
        runOnUiThread(() -> {
            View decorView = getWindow().getDecorView();
            decorView.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            );
            applyEdgeToEdgeSystemBars();
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            if (isImmersiveActive) {
                applyImmersiveFlags();
            } else {
                applyEdgeToEdgeSystemBars();
            }
        }
    }

    private class ImmersiveBridge {
        @JavascriptInterface
        public void enterImmersive() {
            isImmersiveActive = true;
            applyImmersiveFlags();
        }

        @JavascriptInterface
        public void exitImmersive() {
            isImmersiveActive = false;
            clearImmersiveFlags();
        }

        @JavascriptInterface
        public void setStatusBarAppearance(final boolean useDarkIcons) {
            lightStatusBarIcons = useDarkIcons;
            if (!isImmersiveActive) {
                applyEdgeToEdgeSystemBars();
            }
        }
    }

    private class PermissionsBridge {
        @JavascriptInterface
        public boolean hasMediaPermissions() {
            return hasAnyMediaPermission();
        }

        @JavascriptInterface
        public void requestMediaPermissions() {
            runOnUiThread(() -> {
                permissionPromptedThisSession = true;
                requestMissingMediaPermissions();
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.fromParts("package", getPackageName(), null));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {}
            });
        }
    }

    private class DeviceBridge {
        @JavascriptInterface
        public void setBrightness(final float level) {
            runOnUiThread(() -> {
                try {
                    float clamped = Math.max(0.01f, Math.min(1.0f, level));
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = clamped;
                    getWindow().setAttributes(lp);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void resetBrightness() {
            runOnUiThread(() -> {
                try {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
                    getWindow().setAttributes(lp);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public float getBrightness() {
            try {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                if (lp.screenBrightness >= 0f) {
                    return Math.max(0.01f, Math.min(1.0f, lp.screenBrightness));
                }
                int sys = Settings.System.getInt(getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128);
                return Math.max(0.01f, Math.min(1.0f, sys / 255f));
            } catch (Exception ignored) {
                return 0.5f;
            }
        }

        @JavascriptInterface
        public void setOrientationMode(final String mode) {
            runOnUiThread(() -> {
                try {
                    if ("landscape".equalsIgnoreCase(mode) || "sensor_landscape".equalsIgnoreCase(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else if ("portrait".equalsIgnoreCase(mode) || "sensor_portrait".equalsIgnoreCase(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                    } else if ("unspecified".equalsIgnoreCase(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    } else {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                    }
                } catch (Exception ignored) {}
            });
        }
    }

    private File resolveExternalFile(String rawPath) {
        try {
            if (rawPath == null) return null;
            String s = rawPath.trim();
            if (s.isEmpty()) return null;
            s = s.replaceFirst("^https?://localhost(:\\\\d+)?/_capacitor_file_", "");
            s = s.replaceFirst("^file://", "");
            try {
                s = URLDecoder.decode(s, "UTF-8");
            } catch (Exception ignored) {}
            s = s.replace('\\\\', '/');
            s = s.replaceFirst("^/+storage/emulated/(?:0|legacy)/?", "");
            s = s.replaceFirst("^/+sdcard/?", "");
            s = s.replaceFirst("^/+mnt/sdcard/?", "");
            s = s.replaceFirst("^/+", "");
            s = s.replaceAll("/+", "/");
            if (s.isEmpty() || s.contains("..")) return null;
            File root = new File("/storage/emulated/0");
            if (!root.exists()) {
                root = Environment.getExternalStorageDirectory();
            }
            File resolved = new File(root, s);
            String rootCanon = root.getCanonicalPath();
            String fileCanon = resolved.getCanonicalPath();
            if (!fileCanon.startsWith(rootCanon)) return null;
            return resolved;
        } catch (Exception e) {
            return null;
        }
    }

    private void ensureNomediaIfHiddenDir(File destDir) {
        if (destDir == null) return;
        String name = destDir.getName();
        if ("BunnyVault".equalsIgnoreCase(name)
            || "BunnyBin".equalsIgnoreCase(name)
            || ".BunnyBin".equalsIgnoreCase(name)
            || ".BunnyVault".equalsIgnoreCase(name)) {
            try {
                File nomedia = new File(destDir, ".nomedia");
                if (!nomedia.exists()) {
                    nomedia.createNewFile();
                }
            } catch (Exception ignored) {}
        }
    }

    private class AndroidFileBridge {
        @JavascriptInterface
        public boolean isAllFilesAccessGranted() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                return Environment.isExternalStorageManager();
            }
            return true;
        }

        @JavascriptInterface
        public void requestAllFilesAccess() {
            openAllFilesAccessSettings();
        }

        @JavascriptInterface
        public boolean deleteFile(final String filePath) {
            try {
                File target = resolveExternalFile(filePath);
                if (target == null) return false;
                boolean deleted = false;
                if (target.exists()) {
                    deleted = target.delete();
                }
                if (deleted) {
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[] { target.getAbsolutePath() },
                        null,
                        null
                    );
                }
                return deleted;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean moveFile(final String srcPath, final String destPath) {
            File src = resolveExternalFile(srcPath);
            File dest = resolveExternalFile(destPath);
            if (src == null || dest == null || !src.exists() || !src.isFile()) {
                return false;
            }
            try {
                File parent = dest.getParentFile();
                if (parent != null && !parent.exists()) {
                    parent.mkdirs();
                }
                ensureNomediaIfHiddenDir(parent);

                if (dest.exists()) {
                    dest.delete();
                }

                boolean moved = src.renameTo(dest);
                if (!moved) {
                    InputStream in = null;
                    OutputStream out = null;
                    try {
                        in = new FileInputStream(src);
                        out = new FileOutputStream(dest);
                        byte[] buf = new byte[65536];
                        int len;
                        while ((len = in.read(buf)) > 0) {
                            out.write(buf, 0, len);
                        }
                        out.flush();
                    } finally {
                        if (in != null) try { in.close(); } catch (Exception ignored) {}
                        if (out != null) try { out.close(); } catch (Exception ignored) {}
                    }
                    if (dest.exists() && dest.length() == src.length()) {
                        moved = src.delete();
                    } else {
                        if (dest.exists()) dest.delete();
                        moved = false;
                    }
                }

                if (moved) {
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[] { src.getAbsolutePath(), dest.getAbsolutePath() },
                        null,
                        null
                    );
                }
                return moved;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String getVideoThumbnail(final String filePath) {
            Bitmap rawBmp = null;
            Bitmap thumbBmp = null;
            FileOutputStream fos = null;
            try {
                File videoFile = resolveExternalFile(filePath);
                if (videoFile == null || !videoFile.exists() || !videoFile.isFile()) {
                    return "";
                }

                File thumbDir = new File(getCacheDir(), "bunny_thumbs");
                if (!thumbDir.exists()) {
                    thumbDir.mkdirs();
                }

                String sig = videoFile.getAbsolutePath() + "|" + videoFile.length() + "|" + videoFile.lastModified();
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] digest = md.digest(sig.getBytes("UTF-8"));
                StringBuilder hex = new StringBuilder();
                for (byte b : digest) {
                    hex.append(String.format("%02x", b & 0xff));
                }

                File outFile = new File(thumbDir, hex.toString() + ".jpg");
                if (outFile.exists() && outFile.length() > 0) {
                    return "file://" + outFile.getAbsolutePath();
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        rawBmp = ThumbnailUtils.createVideoThumbnail(videoFile, new Size(240, 135), null);
                    } catch (Exception ignored) {
                        rawBmp = null;
                    }
                } else {
                    try {
                        rawBmp = ThumbnailUtils.createVideoThumbnail(
                            videoFile.getAbsolutePath(),
                            MediaStore.Video.Thumbnails.MINI_KIND
                        );
                    } catch (Exception ignored) {
                        rawBmp = null;
                    }
                }

                if (rawBmp == null) {
                    MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                    try {
                        retriever.setDataSource(videoFile.getAbsolutePath());
                        rawBmp = retriever.getFrameAtTime(1500000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                        if (rawBmp == null) {
                            rawBmp = retriever.getFrameAtTime();
                        }
                    } catch (Exception ignored) {
                        rawBmp = null;
                    } finally {
                        try { retriever.release(); } catch (Exception ignored) {}
                    }
                }

                if (rawBmp == null) {
                    return "";
                }

                if (rawBmp.getWidth() == 240 && rawBmp.getHeight() == 135) {
                    thumbBmp = rawBmp;
                } else {
                    thumbBmp = ThumbnailUtils.extractThumbnail(rawBmp, 240, 135);
                }

                if (thumbBmp == null) {
                    thumbBmp = rawBmp;
                }

                File tmpFile = new File(thumbDir, hex.toString() + ".tmp");
                fos = new FileOutputStream(tmpFile);
                thumbBmp.compress(Bitmap.CompressFormat.JPEG, 78, fos);
                fos.flush();
                fos.close();
                fos = null;

                if (tmpFile.exists() && tmpFile.length() > 0) {
                    if (outFile.exists()) outFile.delete();
                    if (!tmpFile.renameTo(outFile)) {
                        return "file://" + tmpFile.getAbsolutePath();
                    }
                    return "file://" + outFile.getAbsolutePath();
                }
                return "";
            } catch (Exception e) {
                return "";
            } finally {
                if (fos != null) try { fos.close(); } catch (Exception ignored) {}
                if (thumbBmp != null && thumbBmp != rawBmp && !thumbBmp.isRecycled()) {
                    try { thumbBmp.recycle(); } catch (Exception ignored) {}
                }
                if (rawBmp != null && !rawBmp.isRecycled()) {
                    try { rawBmp.recycle(); } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public void startMediaStoreScan(final boolean includeHidden, final String requestId) {
            final String safeId = (requestId != null && !requestId.trim().isEmpty())
                ? requestId.replaceAll("[^a-zA-Z0-9_-]", "")
                : String.valueOf(System.currentTimeMillis());
            new Thread(() -> {
                String json = "[]";
                boolean ok = false;
                try {
                    json = buildMediaStoreScanJson(includeHidden);
                    ok = true;
                } catch (Exception e) {
                    json = "[]";
                    ok = false;
                }
                pendingScanResults.put(safeId, json);
                final boolean scanOk = ok;
                runOnUiThread(() -> {
                    if (MainActivity.this.bridge != null && MainActivity.this.bridge.getWebView() != null) {
                        String js = "window.dispatchEvent(new CustomEvent('bunny-mediastore-scan-done', { detail: { id: '"
                            + safeId + "', ok: " + scanOk + " } }));";
                        MainActivity.this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                });
            }).start();
        }

        @JavascriptInterface
        public String consumeMediaStoreScanResult(final String requestId) {
            if (requestId == null) return "[]";
            String removed = pendingScanResults.remove(requestId);
            return removed != null ? removed : "[]";
        }

        @JavascriptInterface
        public String scanMediaStore(final boolean includeHidden) {
            try {
                return buildMediaStoreScanJson(includeHidden);
            } catch (Exception e) {
                return "[]";
            }
        }

        @JavascriptInterface
        public String getInitialExternalMedia() {
            String json = pendingExternalMediaJson;
            pendingExternalMediaJson = null;
            return json != null ? json : "";
        }

        @JavascriptInterface
        public String getAppVersion() {
            try {
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                return (pInfo != null && pInfo.versionName != null) ? pInfo.versionName : "3.0.0";
            } catch (Exception e) {
                return "3.0.0";
            }
        }

        @JavascriptInterface
        public void downloadAndInstallUpdate(final String apkUrl, final String fileName) {
            if (apkDownloadInProgress) return;
            if (apkUrl == null || !apkUrl.trim().startsWith("https://")) {
                dispatchApkEvent("apk-download-error", "'Invalid update URL'");
                return;
            }
            apkDownloadInProgress = true;
            new Thread(() -> {
                HttpURLConnection conn = null;
                InputStream in = null;
                FileOutputStream out = null;
                try {
                    File cacheDir = getExternalCacheDir();
                    if (cacheDir == null) cacheDir = getCacheDir();
                    if (!cacheDir.exists()) cacheDir.mkdirs();

                    deleteCachedApks(getExternalCacheDir());
                    deleteCachedApks(getCacheDir());

                    String safeName = (fileName == null || fileName.trim().isEmpty())
                        ? "Bunny-Player-update.apk"
                        : fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
                    if (!safeName.toLowerCase().endsWith(".apk")) safeName += ".apk";

                    File outFile = new File(cacheDir, safeName);
                    if (outFile.exists()) outFile.delete();

                    dispatchApkEvent("apk-download-progress", "0");

                    String currentUrl = apkUrl.trim();
                    int redirects = 0;
                    while (redirects < 6) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "BunnyPlayer-Android-OTA");
                        conn.connect();
                        int code = conn.getResponseCode();
                        if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null || loc.isEmpty()) {
                                throw new Exception("Empty redirect location");
                            }
                            currentUrl = new URL(url, loc).toString();
                            redirects++;
                            continue;
                        }
                        if (code < 200 || code >= 300) {
                            throw new Exception("HTTP " + code);
                        }
                        break;
                    }

                    long total = conn.getContentLengthLong();
                    in = new BufferedInputStream(conn.getInputStream());
                    out = new FileOutputStream(outFile);
                    byte[] buf = new byte[32768];
                    long downloaded = 0L;
                    int lastPct = -1;
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                        downloaded += read;
                        if (total > 0) {
                            int pct = (int) Math.min(99L, (downloaded * 100L) / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                dispatchApkEvent("apk-download-progress", String.valueOf(pct));
                            }
                        }
                    }
                    out.flush();
                    out.close();
                    out = null;
                    in.close();
                    in = null;

                    dispatchApkEvent("apk-download-progress", "100");
                    launchApkInstaller(outFile);
                } catch (Exception e) {
                    String msg = e.getMessage() != null ? e.getMessage().replace("'", "") : "Download failed";
                    dispatchApkEvent("apk-download-error", "'" + msg + "'");
                } finally {
                    apkDownloadInProgress = false;
                    if (in != null) try { in.close(); } catch (Exception ignored) {}
                    if (out != null) try { out.close(); } catch (Exception ignored) {}
                    if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }).start();
        }

        @JavascriptInterface
        public void updateMediaNotification(final String title, final String artist, final boolean isPlaying) {
            pushNativeMediaNotification(title, artist, isPlaying, 0L, 0L, mediaIsAudio);
        }
    }

    private boolean isProtectedMediaPath(String relPath) {
        if (relPath == null || relPath.isEmpty()) return false;
        String lower = relPath.toLowerCase(Locale.US);
        String[] parts = lower.split("/");
        for (String p : parts) {
            if (".bunnyvault".equals(p) || "bunnyvault".equals(p)
                || ".bunnybin".equals(p) || "bunnybin".equals(p)) {
                return true;
            }
        }
        return lower.equals("android/data")
            || lower.startsWith("android/data/")
            || lower.equals("android/obb")
            || lower.startsWith("android/obb/")
            || lower.equals("lost.dir")
            || lower.startsWith("lost.dir/");
    }

    private boolean isHiddenMediaPath(String relPath) {
        if (relPath == null || relPath.isEmpty()) return false;
        String[] parts = relPath.split("/");
        for (String p : parts) {
            if (p != null && p.startsWith(".")) return true;
        }
        String lower = relPath.toLowerCase(Locale.US);
        return lower.contains("/thumbnails/") || lower.startsWith("thumbnails/");
    }

    private String getLowerExtension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot >= name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.US);
    }

    private String guessMimeFromExt(String ext, boolean isAudio) {
        if ("mkv".equals(ext)) return "video/x-matroska";
        if ("webm".equals(ext)) return isAudio ? "audio/webm" : "video/webm";
        if ("mov".equals(ext)) return "video/quicktime";
        if ("avi".equals(ext)) return "video/x-msvideo";
        if ("ts".equals(ext) || "m2ts".equals(ext)) return "video/mp2t";
        if ("mp3".equals(ext)) return "audio/mpeg";
        if ("m4a".equals(ext)) return "audio/mp4";
        if ("wav".equals(ext)) return "audio/wav";
        if ("flac".equals(ext)) return "audio/flac";
        if ("ogg".equals(ext) || "opus".equals(ext)) return "audio/ogg";
        if ("aac".equals(ext)) return "audio/aac";
        return isAudio ? "audio/mpeg" : "video/mp4";
    }

    private void appendMediaRecord(
        JSONArray out,
        Set<String> seenAbsLower,
        String absPath,
        String displayName,
        long size,
        long mtimeMs,
        String mimeType,
        boolean isAudio,
        String rootPrefix,
        boolean includeHidden
    ) {
        try {
            if (absPath == null || absPath.isEmpty()) return;
            String normalizedAbs = absPath.replace('\\\\', '/');
            String key = normalizedAbs.toLowerCase(Locale.US);
            if (seenAbsLower.contains(key)) return;

            String relPath = normalizedAbs;
            if (normalizedAbs.startsWith(rootPrefix)) {
                relPath = normalizedAbs.substring(rootPrefix.length());
            }
            while (relPath.startsWith("/")) relPath = relPath.substring(1);
            if (relPath.isEmpty()) return;

            if (isProtectedMediaPath(relPath)) return;
            boolean hidden = isHiddenMediaPath(relPath);
            if (!includeHidden && hidden) return;

            String name = (displayName != null && !displayName.trim().isEmpty()) ? displayName.trim() : "";
            int slashIdx = relPath.lastIndexOf('/');
            if (name.isEmpty()) {
                name = slashIdx >= 0 ? relPath.substring(slashIdx + 1) : relPath;
            }
            if (name.isEmpty()) return;

            String ext = getLowerExtension(name);
            if (!VIDEO_EXTS.contains(ext) && !AUDIO_EXTS.contains(ext)) {
                if (mimeType == null || (!mimeType.startsWith("video/") && !mimeType.startsWith("audio/"))) {
                    return;
                }
            }

            File f = new File(absPath);
            if (!f.exists() || !f.isFile()) return;
            long finalSize = size > 0 ? size : f.length();
            long finalMtime = mtimeMs > 0 ? mtimeMs : f.lastModified();

            String folder = "Internal Storage";
            if (slashIdx > 0) {
                String parentPath = relPath.substring(0, slashIdx);
                int prevSlash = parentPath.lastIndexOf('/');
                folder = prevSlash >= 0 ? parentPath.substring(prevSlash + 1) : parentPath;
                if (folder.isEmpty()) folder = "Internal Storage";
            }

            String finalMime = (mimeType != null && !mimeType.isEmpty())
                ? mimeType
                : guessMimeFromExt(ext, isAudio || AUDIO_EXTS.contains(ext));

            JSONObject obj = new JSONObject();
            obj.put("name", name);
            obj.put("size", finalSize);
            obj.put("mtime", finalMtime);
            obj.put("type", finalMime);
            obj.put("folder", folder);
            obj.put("relPath", relPath);
            obj.put("uri", "file://" + normalizedAbs);
            obj.put("isNativeFile", true);
            obj.put("isHidden", hidden);
            obj.put("isAudio", isAudio || AUDIO_EXTS.contains(ext));
            out.put(obj);
            seenAbsLower.add(key);
        } catch (Exception ignored) {}
    }

    private void queryMediaStoreBucket(
        JSONArray out,
        Set<String> seenAbsLower,
        Uri contentUri,
        boolean isAudio,
        String rootPrefix,
        boolean includeHidden
    ) {
        Cursor cursor = null;
        try {
            String[] projection = new String[] {
                MediaStore.MediaColumns.DATA,
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.SIZE,
                MediaStore.MediaColumns.DATE_MODIFIED,
                MediaStore.MediaColumns.MIME_TYPE
            };
            String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";
            cursor = getContentResolver().query(contentUri, projection, null, null, sortOrder);
            if (cursor == null) return;

            int dataIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATA);
            int nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int sizeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int modIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);
            int mimeIdx = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);

            if (dataIdx < 0) return;

            while (cursor.moveToNext()) {
                String absPath = cursor.getString(dataIdx);
                String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                long size = sizeIdx >= 0 ? cursor.getLong(sizeIdx) : 0L;
                long modSec = modIdx >= 0 ? cursor.getLong(modIdx) : 0L;
                String mime = mimeIdx >= 0 ? cursor.getString(mimeIdx) : "";
                appendMediaRecord(
                    out,
                    seenAbsLower,
                    absPath,
                    name,
                    size,
                    modSec > 0 ? modSec * 1000L : 0L,
                    mime,
                    isAudio,
                    rootPrefix,
                    includeHidden
                );
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) {
                try { cursor.close(); } catch (Exception ignored) {}
            }
        }
    }

    private void scanHiddenDirsNative(
        File dir,
        int depth,
        boolean insideHiddenBranch,
        String rootPrefix,
        Set<String> seenAbsLower,
        JSONArray out
    ) {
        if (depth > 5 || dir == null || !dir.isDirectory()) return;
        File[] children = dir.listFiles();
        if (children == null) return;

        for (File child : children) {
            if (child == null) continue;
            String name = child.getName();
            if (name == null || name.isEmpty() || ".".equals(name) || "..".equals(name)) continue;

            String abs = child.getAbsolutePath().replace('\\\\', '/');
            String rel = abs.startsWith(rootPrefix) ? abs.substring(rootPrefix.length()) : abs;
            while (rel.startsWith("/")) rel = rel.substring(1);
            if (isProtectedMediaPath(rel)) continue;

            String lowerName = name.toLowerCase(Locale.US);
            if (child.isDirectory()) {
                if (".thumbnails".equals(lowerName) || "thumbnails".equals(lowerName)) continue;
                boolean nextHidden = insideHiddenBranch || name.startsWith(".");
                if (nextHidden || depth < 3) {
                    scanHiddenDirsNative(child, depth + 1, nextHidden, rootPrefix, seenAbsLower, out);
                }
            } else if (child.isFile()) {
                boolean isHiddenFile = insideHiddenBranch || name.startsWith(".");
                if (!isHiddenFile) continue;
                String ext = getLowerExtension(name);
                boolean isVid = VIDEO_EXTS.contains(ext);
                boolean isAud = AUDIO_EXTS.contains(ext);
                if (!isVid && !isAud) continue;
                appendMediaRecord(
                    out,
                    seenAbsLower,
                    abs,
                    name,
                    child.length(),
                    child.lastModified(),
                    guessMimeFromExt(ext, isAud),
                    isAud,
                    rootPrefix,
                    true
                );
            }
        }
    }

    private String buildMediaStoreScanJson(boolean includeHidden) {
        JSONArray out = new JSONArray();
        Set<String> seenAbsLower = new HashSet<>();

        File rootDir = new File("/storage/emulated/0");
        if (!rootDir.exists()) {
            rootDir = Environment.getExternalStorageDirectory();
        }
        String rootPrefix = rootDir != null ? rootDir.getAbsolutePath().replace('\\\\', '/') : "/storage/emulated/0";
        if (!rootPrefix.endsWith("/")) rootPrefix = rootPrefix + "/";

        queryMediaStoreBucket(out, seenAbsLower, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, false, rootPrefix, includeHidden);
        queryMediaStoreBucket(out, seenAbsLower, MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, rootPrefix, includeHidden);

        if (includeHidden && rootDir != null && rootDir.exists()) {
            scanHiddenDirsNative(rootDir, 0, false, rootPrefix, seenAbsLower, out);
        }

        return out.toString();
    }

    private void deleteCachedApks(File dir) {
        if (dir == null || !dir.exists() || !dir.isDirectory()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f != null && f.isFile() && f.getName().toLowerCase().endsWith(".apk")) {
                try { f.delete(); } catch (Exception ignored) {}
            }
        }
    }

    private void dispatchApkEvent(final String eventName, final String detailExpr) {
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String js = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: " + detailExpr + " }));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    private void launchApkInstaller(final File apkFile) {
        if (apkFile == null || !apkFile.exists()) {
            dispatchApkEvent("apk-download-error", "'Downloaded APK not found'");
            return;
        }
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                    pendingApkInstallFile = apkFile;
                    dispatchApkEvent("apk-download-state", "'permission_needed'");
                    Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                    permIntent.setData(Uri.parse("package:" + getPackageName()));
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(permIntent);
                    return;
                }
                Uri apkUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(installIntent);
                dispatchApkEvent("apk-download-state", "'installer_launched'");
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage().replace("'", "") : "Installer launch failed";
                dispatchApkEvent("apk-download-error", "'" + msg + "'");
            }
        });
    }

    private Rational buildSafePiPRational(int width, int height) {
        int w = width > 0 ? width : 16;
        int h = height > 0 ? height : 9;
        float ratio = (float) w / (float) h;
        if (ratio > 2.38f) {
            return new Rational(238, 100);
        }
        if (ratio < 0.42f) {
            return new Rational(42, 100);
        }
        return new Rational(w, h);
    }

    private void triggerNativePiP() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return;
        runOnUiThread(() -> {
            try {
                PictureInPictureParams params = new PictureInPictureParams.Builder()
                    .setAspectRatio(buildSafePiPRational(mediaVideoWidth, mediaVideoHeight))
                    .build();
                enterPictureInPictureMode(params);
            } catch (Exception ignored) {}
        });
    }

    private void requestNotificationPermissionOnceIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ASKED_NOTIF, false)) return;
        prefs.edit().putBoolean(KEY_ASKED_NOTIF, true).apply();
        runOnUiThread(() -> {
            try {
                ActivityCompat.requestPermissions(
                    MainActivity.this,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    NOTIF_PERMISSION_REQUEST_CODE
                );
            } catch (Exception ignored) {}
        });
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (mediaIsPlaying && !mediaIsAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            triggerNativePiP();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String flag = isInPictureInPictureMode ? "true" : "false";
                String js = "try{document.body.classList.toggle('in-pip-mode'," + flag + ");}catch(e){}"
                    + "window.dispatchEvent(new CustomEvent('pip-mode-change', { detail: " + flag + " }));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onMediaCommand(final String action, final long positionMs) {
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String safeAction = action == null ? "" : action.replace("'", "");
                String js = "window.dispatchEvent(new CustomEvent('bunny-media-action', { detail: { action: '"
                    + safeAction + "', positionMs: " + positionMs + " } }));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onDestroy() {
        MediaPlaybackService.setCommandListener(null);
        try {
            stopService(new Intent(this, MediaPlaybackService.class));
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    private void pushNativeMediaNotification(final String title, final String artist, final boolean isPlaying, final long durationMs, final long positionMs, final boolean isAudio) {
        mediaIsPlaying = isPlaying;
        mediaIsAudio = isAudio;
        requestNotificationPermissionOnceIfNeeded();
        try {
            Intent intent = new Intent(MainActivity.this, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_UPDATE);
            intent.putExtra(MediaPlaybackService.EXTRA_TITLE, (title != null && !title.trim().isEmpty()) ? title : "Bunny Player");
            intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, (artist != null && !artist.trim().isEmpty()) ? artist : "Bunny Player Pro Engine");
            intent.putExtra(MediaPlaybackService.EXTRA_IS_PLAYING, isPlaying);
            intent.putExtra(MediaPlaybackService.EXTRA_DURATION, Math.max(0L, durationMs));
            intent.putExtra(MediaPlaybackService.EXTRA_POSITION, Math.max(0L, positionMs));
            if (isPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(MainActivity.this, intent);
            } else {
                startService(intent);
            }
        } catch (Exception ignored) {}
    }

    private class AndroidMediaBridge {
        @JavascriptInterface
        public void setPlayingState(final boolean isPlaying, final int videoWidth, final int videoHeight) {
            mediaIsPlaying = isPlaying;
            if (videoWidth > 0 && videoHeight > 0) {
                mediaVideoWidth = videoWidth;
                mediaVideoHeight = videoHeight;
            }
        }

        @JavascriptInterface
        public void enterPiP() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                triggerNativePiP();
            }
        }

        @JavascriptInterface
        public void updateMediaSession(final String title, final String artist, final boolean isPlaying, final long durationMs, final long positionMs, final boolean isAudio) {
            pushNativeMediaNotification(title, artist, isPlaying, durationMs, positionMs, isAudio);
        }

        @JavascriptInterface
        public void stopMediaSession() {
            mediaIsPlaying = false;
            try {
                Intent intent = new Intent(MainActivity.this, MediaPlaybackService.class);
                intent.setAction(MediaPlaybackService.ACTION_STOP);
                startService(intent);
            } catch (Exception ignored) {}
        }
    }
}
`;

  fs.writeFileSync(path.join(javaDir, "MediaPlaybackService.java"), mediaPlaybackServiceJava, "utf8");
  fs.writeFileSync(path.join(javaDir, "MainActivity.java"), mainActivityJava, "utf8");
  console.log("Wrote MediaPlaybackService.java and MainActivity.java successfully.");
}

function configureStyles(rootDir) {
  const stylesPath = path.join(rootDir, "android/app/src/main/res/values/styles.xml");
  if (!fs.existsSync(stylesPath)) {
    console.warn(`styles.xml not found at ${stylesPath}, skipping theme patch.`);
    return;
  }

  let xml = fs.readFileSync(stylesPath, "utf8");
  if (!xml.includes("xmlns:tools=")) {
    xml = xml.replace("<resources>", '<resources xmlns:tools="http://schemas.android.com/tools">');
  }
  const items = [
    {
      key: "android:windowLayoutInDisplayCutoutMode",
      line: '        <item name="android:windowLayoutInDisplayCutoutMode" tools:targetApi="p">shortEdges</item>'
    },
    {
      key: "android:windowDrawsSystemBarBackgrounds",
      line: '        <item name="android:windowDrawsSystemBarBackgrounds">true</item>'
    },
    {
      key: "android:statusBarColor",
      line: '        <item name="android:statusBarColor">@android:color/transparent</item>'
    },
    {
      key: "android:navigationBarColor",
      line: '        <item name="android:navigationBarColor">@android:color/transparent</item>'
    }
  ];
  xml = xml
    .replace(/(<item\s+name="android:statusBarColor">)[^<]*(<\/item>)/g, "$1@android:color/transparent$2")
    .replace(/(<item\s+name="android:navigationBarColor">)[^<]*(<\/item>)/g, "$1@android:color/transparent$2");
  const targetTag = 'name="AppTheme.NoActionBar"';
  const idx = xml.indexOf(targetTag);
  if (idx !== -1) {
    const closeIdx = xml.indexOf("</style>", idx);
    if (closeIdx !== -1) {
      const block = xml.slice(idx, closeIdx);
      const toAdd = items.filter((it) => !block.includes(it.key)).map((it) => it.line).join("\n");
      if (toAdd) {
        xml = xml.slice(0, closeIdx) + toAdd + "\n    " + xml.slice(closeIdx);
      }
    }
  }
  fs.writeFileSync(stylesPath, xml, "utf8");
  console.log("Updated styles.xml successfully.");
}

function configureGradle(rootDir) {
  const gradlePath = path.join(rootDir, "android/app/build.gradle");
  if (!fs.existsSync(gradlePath)) {
    throw new Error(`build.gradle not found at ${gradlePath}`);
  }

  const appId = "com.bunnyplayer.proengine2026";
  const versionCode = process.env.APP_VERSION_CODE || "1";
  const versionName = process.env.APP_VERSION_NAME || "3.0.1";
  const storePass = process.env.STORE_PASS || "bunnyplayer";
  const keyAlias = process.env.KEY_ALIAS || "bunnyplayer";
  const keyPass = process.env.KEY_PASS || storePass;

  // Ensure android/app/src/main/assets directory exists for Google verification token bundling
  ensureDir(path.join(rootDir, "android/app/src/main/assets"));

  let gradle = fs.readFileSync(gradlePath, "utf8");
  gradle = gradle.replace(/namespace\s+"[^"]*"/, `namespace "${appId}"`);
  gradle = gradle.replace(/applicationId\s+"[^"]*"/, `applicationId "${appId}"`);
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

  if (!/sourceSets\s*\{[\s\S]*?assets\.srcDirs/.test(gradle)) {
    const sourceSetsBlock = [
      "",
      "    sourceSets {",
      "        main {",
      "            assets.srcDirs = ['src/main/assets']",
      "        }",
      "    }",
      ""
    ].join("\n");
    if (gradle.includes("buildTypes {")) {
      gradle = gradle.replace("buildTypes {", `${sourceSetsBlock}    buildTypes {`);
    } else {
      gradle = gradle.replace("android {", `android {\n${sourceSetsBlock}`);
    }
  }

  const signingBlock = [
    "",
    "    signingConfigs {",
    "        bunnyFixed {",
    '            storeFile file("bunny-signing.keystore")',
    '            storeType "PKCS12"',
    `            storePassword "${storePass}"`,
    `            keyAlias "${keyAlias}"`,
    `            keyPassword "${keyPass}"`,
    "            enableV1Signing true",
    "            enableV2Signing true",
    "        }",
    "    }",
    ""
  ].join("\n");

  if (!gradle.includes("bunnyFixed")) {
    if (gradle.includes("buildTypes {")) {
      gradle = gradle.replace("buildTypes {", `${signingBlock}    buildTypes {`);
    } else {
      gradle = gradle.replace("android {", `android {\n${signingBlock}`);
    }
    gradle = gradle.replace(
      /buildTypes\s*\{/,
      (m) => `${m}\n        debug {\n            signingConfig signingConfigs.bunnyFixed\n        }`
    );
  }

  // Enable R8 code shrinking, resource shrinking & consistent signing on release APK
  if (/release\s*\{[\s\S]*?\}/.test(gradle)) {
    gradle = gradle.replace(/release\s*\{([\s\S]*?)\}/, (full, body) => {
      let nextBody = body;
      if (/minifyEnabled\s+\w+/.test(nextBody)) {
        nextBody = nextBody.replace(/minifyEnabled\s+\w+/, "minifyEnabled true");
      } else {
        nextBody = `\n            minifyEnabled true${nextBody}`;
      }
      if (/shrinkResources\s+\w+/.test(nextBody)) {
        nextBody = nextBody.replace(/shrinkResources\s+\w+/, "shrinkResources true");
      } else {
        nextBody = nextBody.replace(/minifyEnabled\s+true/, "minifyEnabled true\n            shrinkResources true");
      }
      nextBody = nextBody.replace("proguard-android.txt", "proguard-android-optimize.txt");
      if (!/signingConfig\s+signingConfigs\.bunnyFixed/.test(nextBody)) {
        nextBody = `${nextBody.trimEnd()}\n            signingConfig signingConfigs.bunnyFixed\n        `;
      }
      return `release {${nextBody}}`;
    });
  } else {
    gradle = gradle.replace(
      /buildTypes\s*\{/,
      (m) =>
        `${m}\n        release {\n            minifyEnabled true\n            shrinkResources true\n            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'\n            signingConfig signingConfigs.bunnyFixed\n        }`
    );
  }

  if (!gradle.includes("androidx.media:media:")) {
    gradle = gradle.replace(
      /dependencies\s*\{/,
      (m) => `${m}\n    implementation "androidx.media:media:1.7.0"`
    );
  }

  fs.writeFileSync(gradlePath, gradle, "utf8");

  // Preserve @JavascriptInterface bridges & Bunny Player Java classes during R8 minification
  const proguardPath = path.join(rootDir, "android/app/proguard-rules.pro");
  const proguardRules = [
    "-keepattributes JavascriptInterface,Annotation,Signature,InnerClasses,EnclosingMethod",
    "-keepclassmembers class * {",
    "    @android.webkit.JavascriptInterface <methods>;",
    "}",
    "-keep class com.bunnyplayer.proengine2026.** { *; }",
    "-keep class com.getcapacitor.** { *; }",
    "-dontwarn javax.annotation.**",
    "-dontwarn org.codehaus.mojo.animal_sniffer.**",
    ""
  ].join("\n");
  fs.writeFileSync(proguardPath, proguardRules, "utf8");

  console.log(
    `Configured ${appId} v${versionName} (code ${versionCode}), assets.srcDirs, R8 minifyEnabled+shrinkResources, signingConfigs.bunnyFixed, and androidx.media:media:1.7.0.`
  );
}

function writeNotificationResources(rootDir) {
  const drawableDir = path.join(rootDir, "android/app/src/main/res/drawable");
  const nodpiDir = path.join(rootDir, "android/app/src/main/res/drawable-nodpi");
  ensureDir(drawableDir);
  ensureDir(nodpiDir);

  // Clean monochrome white Bunny silhouette vector for Android status bar / notification small icon
  const bunnyStatXml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    '    android:width="24dp"',
    '    android:height="24dp"',
    '    android:viewportWidth="24"',
    '    android:viewportHeight="24">',
    '    <path',
    '        android:fillColor="#FFFFFF"',
    '        android:pathData="M7.6,2.2C6.4,2.2 5.6,4.0 6.2,6.9L7.1,10.2C5.9,11.3 5.2,12.9 5.2,14.6C5.2,18.2 8.2,21.0 12.0,21.0C15.8,21.0 18.8,18.2 18.8,14.6C18.8,12.9 18.1,11.3 16.9,10.2L17.8,6.9C18.4,4.0 17.6,2.2 16.4,2.2C15.2,2.2 14.1,3.9 13.4,6.7L12.7,9.1C12.5,9.0 12.2,9.0 12.0,9.0C11.8,9.0 11.5,9.0 11.3,9.1L10.6,6.7C9.9,3.9 8.8,2.2 7.6,2.2Z M10.2,12.1L15.4,15.0L10.2,17.9Z"',
    '        android:fillType="evenOdd" />',
    '</vector>',
    ""
  ].join("\n");
  fs.writeFileSync(path.join(drawableDir, "ic_bunny_notification.xml"), bunnyStatXml, "utf8");

  // Copy high-res 512x512 glowing Neon Red Bunny Player artwork into drawable-nodpi for native MediaMetadata
  const srcArtCandidates = [
    path.join(rootDir, "public/bunny-media-artwork.png"),
    path.join(rootDir, "public/icon-512.png")
  ];
  const srcArt = srcArtCandidates.find((p) => fs.existsSync(p));
  if (srcArt) {
    fs.copyFileSync(srcArt, path.join(nodpiDir, "bunny_media_artwork.png"));
    console.log(`Copied native media artwork from ${path.relative(rootDir, srcArt)} -> res/drawable-nodpi/bunny_media_artwork.png`);
  }
  console.log("Wrote ic_bunny_notification.xml monochrome Bunny status bar icon.");
}

function main() {
  const args = new Set(process.argv.slice(2));
  const rootDir = process.cwd();

  if (args.has("--gradle")) {
    configureGradle(rootDir);
    return;
  }

  ensureDir(path.join(rootDir, "android/app/src/main/assets"));
  writeNotificationResources(rootDir);
  configureManifest(rootDir);
  writeFilePathsXml(rootDir);
  writeJavaSources(rootDir);
  configureStyles(rootDir);
}

main();

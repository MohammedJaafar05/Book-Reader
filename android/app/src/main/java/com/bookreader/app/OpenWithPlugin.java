package com.bookreader.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;


@CapacitorPlugin(name = "OpenWith")
public class OpenWithPlugin extends Plugin {
    private JSObject pending;
    private boolean busy;
    private PluginCall waiting;

    @Override
    public void load() {
        handleIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleIntent(intent);
    }

    @PluginMethod
    public synchronized void getPending(PluginCall call) {
        if (busy) {
            waiting = call;               // resolved when the copy finishes
        } else if (pending != null) {
            call.resolve(pending);
            pending = null;
        } else {
            call.resolve(new JSObject());
        }
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) return;
        // consume the intent so it is not handled again if the activity is recreated
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        final Uri src = uri;
        synchronized (this) { busy = true; }
        new Thread(() -> {
            JSObject result = copy(src);
            synchronized (OpenWithPlugin.this) {
                busy = false;
                if (waiting != null) {
                    waiting.resolve(result);
                    waiting = null;
                } else if (hasListeners("fileOpened")) {
                    notifyListeners("fileOpened", result);
                } else {
                    pending = result;
                }
            }
        }).start();
    }

    private JSObject copy(Uri uri) {
        JSObject r = new JSObject();
        try {
            ContentResolver cr = getContext().getContentResolver();
            String name = null;
            if ("content".equals(uri.getScheme())) {
                try (Cursor c = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                } catch (Exception ignored) { }
            }
            if (name == null) name = uri.getLastPathSegment();
            if (name == null || name.isEmpty()) name = "book";
            name = name.replaceAll("[\\/:*?\"<>|]", "_");
            String mime = cr.getType(uri);

            File dir = new File(getContext().getCacheDir(), "openwith");
            if (dir.exists()) {
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
            } else {
                dir.mkdirs();
            }
            File out = new File(dir, name);
            try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                if (in == null) throw new Exception("Cannot read file");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
            r.put("path", "file://" + out.getAbsolutePath());
            r.put("name", name);
            r.put("mimeType", mime == null ? "" : mime);
        } catch (Exception e) {
            r.put("error", String.valueOf(e.getMessage()));
        }
        return r;
    }
}

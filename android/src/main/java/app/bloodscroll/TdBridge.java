package app.bloodscroll;

import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.drinkless.tdlib.JsonClient;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayDeque;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class TdBridge {
    // td_receive is process-global. Even across Activity recreation, drain the
    // previous client through authorizationStateClosed before opening the next.
    private static final ExecutorService RECEIVER = Executors.newSingleThreadExecutor();
    private final WebView web;
    private final File database;
    private final File media;
    private final ArrayDeque<String> pending = new ArrayDeque<>();
    private volatile boolean disposed;
    private boolean ready;
    private boolean started;
    private int client;

    TdBridge(WebView web, File database, File media) {
        this.web = web;
        this.database = database;
        this.media = media;
    }

    @JavascriptInterface
    public synchronized void send(String json) {
        if (disposed || json == null) return;
        try {
            JSONObject request = new JSONObject(json);
            if ("setTdlibParameters".equals(request.getString("@type"))) {
                request.put("database_directory", database.getAbsolutePath());
                request.put("files_directory", media.getAbsolutePath());
                if (!request.has("system_language_code")) request.put("system_language_code", Locale.getDefault().getLanguage());
                if (!request.has("device_model")) request.put("device_model", android.os.Build.MODEL);
                if (!request.has("application_version")) request.put("application_version", "1.0");
            }
            if (client == 0) {
                pending.add(request.toString());
                if (ready) pageReady(); // A request after logOut starts a fresh client.
            } else {
                JsonClient.send(client, request.toString());
            }
        } catch (JSONException e) {
            deliver("{\"@type\":\"error\",\"code\":400,\"message\":\"Invalid TDLib request\"}");
        }
    }

    synchronized void pageReady() {
        ready = true;
        if (started || disposed) return;
        started = true;
        RECEIVER.execute(this::run);
    }

    private void run() {
        JsonClient.execute("{\"@type\":\"setLogVerbosityLevel\",\"new_verbosity_level\":0}");
        synchronized (this) {
            if (disposed) return;
            client = JsonClient.createClientId();
            if (pending.isEmpty()) JsonClient.send(client, "{\"@type\":\"getAuthorizationState\"}");
            while (!pending.isEmpty()) JsonClient.send(client, pending.remove());
        }
        while (true) {
            String json = JsonClient.receive(5.0);
            if (json == null) continue;
            boolean closed = isClosed(json);
            if (closed) {
                synchronized (this) {
                    client = 0;
                    started = false;
                }
            }
            if (!disposed) deliver(json);
            if (closed) return;
        }
    }

    private static boolean isClosed(String json) {
        if (!json.contains("authorizationStateClosed")) return false;
        try {
            JSONObject update = new JSONObject(json);
            return "updateAuthorizationState".equals(update.optString("@type"))
                    && "authorizationStateClosed".equals(update.getJSONObject("authorization_state").optString("@type"));
        } catch (JSONException ignored) {
            return false;
        }
    }

    private void deliver(String json) {
        String script = "window.receiveTD(" + JSONObject.quote(json) + ")";
        web.post(() -> {
            if (!disposed) web.evaluateJavascript(script, null);
        });
    }

    synchronized void close() {
        disposed = true;
        pending.clear();
        if (client != 0) JsonClient.send(client, "{\"@type\":\"close\"}");
    }
}

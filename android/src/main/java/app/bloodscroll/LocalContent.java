package app.bloodscroll;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

final class LocalContent extends WebViewClient {
    private static final String APP = "appassets.androidplatform.net";
    private static final String MEDIA = "media.bloodscroll.local";
    private static final String ORIGIN = "https://" + APP;
    static final String INDEX = ORIGIN + "/index.html";
    private static final String CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
            + "style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
            + "img-src 'self' data: blob: https://" + MEDIA + "; media-src blob: https://" + MEDIA + "; "
            + "connect-src 'self' https://" + MEDIA + "; frame-src 'none'; worker-src 'none'; "
            + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    private final AssetManager assets;
    private final File media;
    private final TdBridge bridge;

    LocalContent(AssetManager assets, File media, TdBridge bridge) {
        this.assets = assets;
        this.media = media;
        this.bridge = bridge;
    }

    @Override
    public void onPageFinished(WebView view, String url) {
        if (INDEX.equals(url)) bridge.pageReady();
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String scheme = uri.getScheme();
        if (request.isForMainFrame() && request.hasGesture() && uri.getHost() != null
                && !APP.equals(uri.getHost()) && !MEDIA.equals(uri.getHost())
                && ("https".equals(scheme) || "http".equals(scheme) || "tg".equals(scheme))) {
            try {
                view.getContext().startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException | SecurityException e) {
                Toast.makeText(view.getContext(), "No app can open this link", Toast.LENGTH_SHORT).show();
            }
        }
        return true; // Never navigate the privileged WebView, including to a local media file.
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String path = uri.getPath();
        if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme())
                || path == null || !path.startsWith("/") || path.indexOf('\0') >= 0
                || (request.isForMainFrame() && !INDEX.equals(uri.toString()))) return denied();
        Map<String, String> headers = new HashMap<>();
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        try {
            if (APP.equals(uri.getEncodedAuthority()) && path.matches("/[a-zA-Z0-9_./-]+") && !path.contains("..")) {
                headers.put("Content-Security-Policy", CSP);
                String type = mime(path);
                String encoding = type.startsWith("text/") ? "UTF-8" : null;
                return new WebResourceResponse(type, encoding, 200, "OK", headers, assets.open(path.substring(1)));
            }
            // getPath() decodes encodeURIComponent exactly once, including %2F.
            if (MEDIA.equals(uri.getEncodedAuthority())) {
                File file = MediaStream.resolve(media, path.substring(1));
                String type = mediaMime(file);
                if (!type.startsWith("image/") && !type.startsWith("video/") && !type.startsWith("audio/")) return denied();
                headers.put("Content-Security-Policy", "default-src 'none'; sandbox");
                headers.put("Access-Control-Allow-Origin", ORIGIN);
                headers.put("Accept-Ranges", "bytes");
                String range = null;
                for (Map.Entry<String, String> entry : request.getRequestHeaders().entrySet()) {
                    if (entry.getKey().equalsIgnoreCase("Range")) range = entry.getValue();
                }
                MediaStream stream;
                try {
                    stream = new MediaStream(file, range);
                } catch (MediaStream.RangeNotSatisfiable e) {
                    headers.put("Content-Range", "bytes */" + e.size);
                    return new WebResourceResponse(type, null, 416, "Range Not Satisfiable", headers, null);
                } catch (IllegalArgumentException e) {
                    // RFC 7233: an invalid or multi-range header may be ignored; serve the whole file.
                    range = null;
                    stream = new MediaStream(file, null);
                }
                headers.put("Content-Length", Long.toString(stream.length));
                if (range == null) return new WebResourceResponse(type, null, 200, "OK", headers, stream);
                headers.put("Content-Range", stream.contentRange);
                return new WebResourceResponse(type, null, 206, "Partial Content", headers, stream);
            }
        } catch (IOException | IllegalArgumentException ignored) {
            // Returning null here would fall through to the network.
        }
        return denied();
    }

    private static String mime(String path) {
        String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (extension) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "wasm": return "application/wasm";
            default:
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                return type == null ? "application/octet-stream" : type;
        }
    }

    // TDLib stores downloads by file id, often without an extension, so MimeTypeMap
    // returns null and images/video fail to load. Sniff the leading bytes instead.
    private static String mediaMime(File file) {
        String byExtension = mime(file.getName());
        if (!"application/octet-stream".equals(byExtension)) return byExtension;
        byte[] head = new byte[16];
        int read = 0;
        try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
            int n;
            while (read < head.length && (n = in.read(head, read, head.length - read)) > 0) read += n;
        } catch (IOException ignored) {
            return byExtension;
        }
        String sniffed = MediaMime.sniff(head, read);
        return sniffed != null ? sniffed : byExtension;
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
    }
}

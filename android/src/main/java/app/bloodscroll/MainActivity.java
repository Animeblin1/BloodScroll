package app.bloodscroll;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.File;

public final class MainActivity extends Activity {
    private static final int PICK_THEME = 1;
    private WebView web;
    private TdBridge bridge;
    private ValueCallback<Uri[]> picker;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setVerticalScrollBarEnabled(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff100c10);
        root.addView(web);
        Window window = getWindow();
        // No immersive mode: the status bar stays visible at all times.
        window.setStatusBarColor(0xff100c10);
        window.setNavigationBarColor(0xff100c10);
        if (Build.VERSION.SDK_INT >= 30) {
            // Edge-to-edge disables adjustResize; pad for the IME ourselves.
            // System bars stay visible; zero their insets after padding so CSS
            // env(safe-area-*) does not double the spacing.
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int bottom = Math.max(insets.getInsets(WindowInsets.Type.ime()).bottom, bars.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return new WindowInsets.Builder(insets)
                        .setInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                                | WindowInsets.Type.displayCutout(), android.graphics.Insets.NONE)
                        .build();
            });
            window.setDecorFitsSystemWindows(false);
        }
        // API 26-29: the decor fits system windows, adjustResize works natively.
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        // The local viewer attaches the video after TDLib resolves the download.
        // By then the original tap is no longer an active WebView user gesture.
        settings.setMediaPlaybackRequiresUserGesture(false);

        File media = new File(getFilesDir(), "media");
        bridge = new TdBridge(web, new File(getNoBackupFilesDir(), "td"), media);
        web.addJavascriptInterface(bridge, "Android");
        web.setWebViewClient(new LocalContent(getAssets(), media, bridge));
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                completePicker(null);
                picker = callback;
                // .attheme and .tdesktop-theme often have no registered MIME type.
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(intent, PICK_THEME);
                } catch (ActivityNotFoundException e) {
                    completePicker(null);
                    Toast.makeText(MainActivity.this, "No document picker installed", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        }
        web.loadUrl(LocalContent.INDEX);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.onBack && window.onBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_THEME) {
            Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
            completePicker(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        }
    }

    private void completePicker(Uri[] result) {
        if (picker != null) picker.onReceiveValue(result);
        picker = null;
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        completePicker(null);
        bridge.close();
        web.removeJavascriptInterface("Android");
        // WebView.destroy() requires the view to be detached first.
        ViewGroup parent = (ViewGroup) web.getParent();
        if (parent != null) parent.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}

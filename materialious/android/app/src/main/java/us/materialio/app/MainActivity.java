package us.materialio.app;

import android.os.Bundle;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebSettings;


import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {
    private static final Pattern YOUTUBE_WIDGET_SCRIPT =
        Pattern.compile("/s/player/[a-zA-Z0-9_-]+/www-widgetapi\\.vflset/www-widgetapi\\.js");
    private static final Pattern YOUTUBE_EMBED = Pattern.compile("/embed/[a-zA-Z0-9_-]{11}");

    private volatile boolean pictureInPicturePlaybackActive = false;
    private volatile boolean automaticPictureInPictureEnabled = true;
    private final PictureInPictureSource pictureInPictureSource = new PictureInPictureSource();

    public void setAutomaticPictureInPictureEnabled(boolean enabled) {
        automaticPictureInPictureEnabled = enabled;
        updatePictureInPictureParams();
    }

    public void setPictureInPicturePlaybackActive(boolean active) {
        pictureInPicturePlaybackActive = active;
        updatePictureInPictureParams();
    }

    /** The video's place in the WebView, in CSS pixels, as the page measured it. */
    public void setPictureInPictureSourceRect(float left, float top, float width, float height) {
        pictureInPictureSource.set(left, top, width, height);
        updatePictureInPictureParams();
    }

    public void clearPictureInPictureSourceRect() {
        pictureInPictureSource.clear();
        updatePictureInPictureParams();
    }

    public void setPictureInPictureAspectRatio(float aspectRatio) {
        pictureInPictureSource.setAspectRatio(aspectRatio);
        updatePictureInPictureParams();
    }

    /** The window shows the video and nothing else, at the video's own ratio. */
    private PictureInPictureParams.Builder pictureInPictureParams() {
        PictureInPictureParams.Builder params = new PictureInPictureParams.Builder()
                .setAspectRatio(pictureInPictureSource.aspectRatio());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            Rect sourceRect = webView != null ? pictureInPictureSource.sourceRect(webView) : null;
            if (sourceRect != null) params.setSourceRectHint(sourceRect);
        }
        return params;
    }

    private void updatePictureInPictureParams() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PictureInPictureParams.Builder params = pictureInPictureParams();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setAutoEnterEnabled(pictureInPicturePlaybackActive && automaticPictureInPictureEnabled);
            }
            setPictureInPictureParams(params.build());
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ColorTheme.class);
        registerPlugin(AndroidTv.class);
        registerPlugin(AndroidPictureInPicture.class);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                // Capacitor serves app assets on this host. Let Chromium fetch the official scripts.
                if (!request.isForMainFrame() && "GET".equals(request.getMethod()) &&
                    "https".equals(url.getScheme()) && "www.youtube.com".equals(url.getAuthority()) &&
                    path != null && ("/iframe_api".equals(path) || YOUTUBE_WIDGET_SCRIPT.matcher(path).matches())) {
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (!request.isForMainFrame() && "https".equals(url.getScheme()) &&
                    "www.youtube-nocookie.com".equals(url.getAuthority()) &&
                    path != null && YOUTUBE_EMBED.matcher(path).matches()) {
                    return false;
                }
                return super.shouldOverrideUrlLoading(view, request);
            }
        });
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && pictureInPicturePlaybackActive && automaticPictureInPictureEnabled) {
            enterPictureInPictureMode(pictureInPictureParams().build());
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (getBridge() != null) {
            com.getcapacitor.PluginHandle plugin = getBridge().getPlugin("AndroidPictureInPicture");
            if (plugin != null && plugin.getInstance() instanceof AndroidPictureInPicture) {
                ((AndroidPictureInPicture) plugin.getInstance())
                        .notifyPictureInPictureModeChanged(isInPictureInPictureMode);
            }
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        WebView webview = getBridge().getWebView();
        webview.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        webview.setVerticalScrollBarEnabled(false);
        webview.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webview.getSettings();
        settings.setMediaPlaybackRequiresUserGesture(false);
    }
}

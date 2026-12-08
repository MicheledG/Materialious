package us.materialio.app;

import android.graphics.Rect;
import android.util.Rational;
import android.webkit.WebView;

/**
 * Where the page's video sits in the WebView, in the WebView's own pixels, and
 * the window's aspect ratio while it is in picture-in-picture.
 *
 * The page measures the playing video (CSS pixels, from the WebView's
 * top-left) and keeps it current as its layout changes. The window is a window
 * onto the whole Activity, so its source rectangle is translated into Activity
 * coordinates here, from where the WebView itself is on screen.
 */
final class PictureInPictureSource {
    /** Android's own bounds for a window: 2.39:1 wide, 1:2.39 tall. */
    private static final float MIN_ASPECT_RATIO = 0.418410f;
    private static final float MAX_ASPECT_RATIO = 2.390000f;
    private static final float DEFAULT_ASPECT_RATIO = 16f / 9f;

    private float left = Float.NaN;
    private float top;
    private float width;
    private float height;
    private float aspectRatio = DEFAULT_ASPECT_RATIO;

    /** Sets the video's visible area in the WebView, in CSS pixels. */
    synchronized void set(float left, float top, float width, float height) {
        if (!(width > 0) || !(height > 0)) {
            clear();
            return;
        }
        this.left = left;
        this.top = top;
        this.width = width;
        this.height = height;
    }

    synchronized void clear() {
        left = Float.NaN;
    }

    synchronized boolean isKnown() {
        return !Float.isNaN(left);
    }

    synchronized void setAspectRatio(float aspectRatio) {
        if (aspectRatio > 0 && !Float.isNaN(aspectRatio) && !Float.isInfinite(aspectRatio)) {
            this.aspectRatio = aspectRatio;
        }
    }

    synchronized Rational aspectRatio() {
        float clamped = Math.max(MIN_ASPECT_RATIO, Math.min(MAX_ASPECT_RATIO, aspectRatio));
        // A tenth of a unit is finer than any display resolves; the denominator stays small.
        return new Rational(Math.max(1, Math.round(clamped * 10)), 10);
    }

    /**
     * The source rectangle in Activity coordinates: the video's place in the
     * WebView plus where the WebView is, clipped to the part of the WebView on
     * screen. Null when the page has not said where its video is.
     */
    synchronized Rect sourceRect(WebView webView) {
        if (!isKnown() || webView.getWidth() <= 0 || webView.getHeight() <= 0) {
            return null;
        }
        int[] location = new int[2];
        webView.getLocationInWindow(location);

        // CSS pixels the page measured are device pixels here.
        float density = webView.getResources().getDisplayMetrics().density;
        int[] visible = visibleRegion(webView);

        int rectLeft = Math.max(location[0], visible[0]);
        int rectTop = Math.max(location[1], visible[1]);
        int rectRight = Math.min(location[0] + Math.round(width * density), visible[2]);
        int rectBottom = Math.min(location[1] + Math.round(height * density), visible[3]);

        if (rectRight <= rectLeft || rectBottom <= rectTop) {
            return null;
        }
        return new Rect(rectLeft, rectTop, rectRight, rectBottom);
    }

    /** The part of the WebView on screen, as window left, top, right, bottom. */
    private static int[] visibleRegion(WebView webView) {
        int[] location = new int[2];
        webView.getLocationInWindow(location);
        int left = location[0];
        int top = location[1];
        int right = left + webView.getWidth();
        int bottom = top + webView.getHeight();
        Rect visibleFrame = new Rect();
        webView.getWindowVisibleDisplayFrame(visibleFrame);
        if (visibleFrame.width() > 0 && visibleFrame.height() > 0) {
            left = Math.max(left, visibleFrame.left);
            top = Math.max(top, visibleFrame.top);
            right = Math.min(right, visibleFrame.right);
            bottom = Math.min(bottom, visibleFrame.bottom);
        }
        return new int[] { left, top, right, bottom };
    }
}

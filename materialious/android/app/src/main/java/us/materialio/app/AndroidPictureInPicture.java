package us.materialio.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AndroidPictureInPicture")
public class AndroidPictureInPicture extends Plugin {
    public void notifyPictureInPictureModeChanged(boolean active) {
        JSObject data = new JSObject();
        data.put("isInPictureInPictureMode", active);
        notifyListeners("pictureInPictureModeChanged", data);
    }

    @PluginMethod
    public void setPlaybackActive(PluginCall call) {
        boolean active = call.getBoolean("active", false);
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).setPictureInPicturePlaybackActive(active);
        }
        call.resolve(new JSObject());
    }

    @PluginMethod
    public void setAutoPipEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).setAutomaticPictureInPictureEnabled(enabled);
        }
        call.resolve(new JSObject());
    }

    /**
     * The video's place in the WebView (CSS pixels, as the page measures it) and
     * the window's aspect ratio. The page re-sends it as its layout changes.
     */
    @PluginMethod
    public void setSourceRect(PluginCall call) {
        if (!(getActivity() instanceof MainActivity)) {
            call.resolve(new JSObject());
            return;
        }
        MainActivity activity = (MainActivity) getActivity();
        JSObject rect = call.getObject("rect");
        if (rect == null) {
            activity.clearPictureInPictureSourceRect();
        } else {
            activity.setPictureInPictureSourceRect(
                    (float) rect.optDouble("left", 0),
                    (float) rect.optDouble("top", 0),
                    (float) rect.optDouble("width", 0),
                    (float) rect.optDouble("height", 0));
        }
        Double aspectRatio = call.getDouble("aspectRatio");
        if (aspectRatio != null && aspectRatio.doubleValue() > 0) {
            activity.setPictureInPictureAspectRatio((float) aspectRatio.doubleValue());
        }
        call.resolve(new JSObject());
    }
}

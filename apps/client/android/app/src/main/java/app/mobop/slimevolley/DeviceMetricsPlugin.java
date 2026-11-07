package app.mobop.slimevolley;

import android.util.DisplayMetrics;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Physical screen metrics so every phone draws the shared court at real millimetre scale.
 * JS: registerPlugin('DeviceMetrics').get() -> { xdpi, ydpi, density, widthPx, heightPx, cssPxPerMm }
 */
@CapacitorPlugin(name = "DeviceMetrics")
public class DeviceMetricsPlugin extends Plugin {
    @PluginMethod
    public void get(PluginCall call) {
        DisplayMetrics dm = getContext().getResources().getDisplayMetrics();
        JSObject out = new JSObject();
        out.put("xdpi", dm.xdpi);
        out.put("ydpi", dm.ydpi);
        out.put("density", dm.density);
        out.put("widthPx", dm.widthPixels);
        out.put("heightPx", dm.heightPixels);
        // WebView CSS px = physical px / density; physical px per mm = xdpi / 25.4.
        out.put("cssPxPerMm", (dm.xdpi / 25.4) / dm.density);
        call.resolve(out);
    }
}

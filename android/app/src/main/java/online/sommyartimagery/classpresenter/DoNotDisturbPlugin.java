package online.sommyartimagery.classpresenter;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Silences calls and notifications while a presentation is on screen, and puts
 * the phone's own setting back afterwards.
 *
 * It uses Android's "alarms only" mode, so alarms still ring. Android only lets
 * an app change this after the person allows "Do Not Disturb access" for the
 * app in the phone's settings, so that grant is requested through openSettings.
 */
@CapacitorPlugin(name = "DoNotDisturb")
public class DoNotDisturbPlugin extends Plugin {
    private static final String PREFS = "classpresenter_dnd";
    private static final String KEY_APPLIED = "applied";
    private static final String KEY_PREVIOUS = "previous_filter";

    /** True between enable() and disable(): the web page wants silence. */
    private boolean wanted = false;

    private NotificationManager manager() {
        return (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private boolean granted() {
        NotificationManager nm = manager();
        return nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && nm.isNotificationPolicyAccessGranted();
    }

    /** Switches to alarms-only, remembering what the phone was set to before. */
    private boolean apply() {
        if (!granted()) return false;
        NotificationManager nm = manager();
        SharedPreferences p = prefs();
        if (!p.getBoolean(KEY_APPLIED, false)) {
            p.edit()
                .putInt(KEY_PREVIOUS, nm.getCurrentInterruptionFilter())
                .putBoolean(KEY_APPLIED, true)
                .apply();
        }
        nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALARMS);
        return true;
    }

    /** Puts the phone's setting back, but only if this app changed it. */
    private void restore() {
        SharedPreferences p = prefs();
        if (!p.getBoolean(KEY_APPLIED, false)) return;
        int previous = p.getInt(KEY_PREVIOUS, NotificationManager.INTERRUPTION_FILTER_ALL);
        p.edit().putBoolean(KEY_APPLIED, false).apply();
        NotificationManager nm = manager();
        if (nm != null && granted() && previous != NotificationManager.INTERRUPTION_FILTER_UNKNOWN) {
            nm.setInterruptionFilter(previous);
        }
    }

    private JSObject status() {
        JSObject result = new JSObject();
        result.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.M);
        result.put("granted", granted());
        result.put("active", prefs().getBoolean(KEY_APPLIED, false));
        return result;
    }

    @Override
    public void load() {
        // The app was closed or killed while silencing: undo it now.
        restore();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the Do Not Disturb settings");
        }
    }

    @PluginMethod
    public void enable(PluginCall call) {
        wanted = true;
        apply();
        call.resolve(status());
    }

    @PluginMethod
    public void disable(PluginCall call) {
        wanted = false;
        handler.removeCallbacks(delayedRestore);
        restore();
        call.resolve(status());
    }

    /**
     * How long to keep the phone silent after the app is paused. A phone call
     * pauses the app the moment it arrives, and handing the phone back right
     * then made the call ring out loud. Waiting lets the call stay quiet, and
     * the phone still goes back to normal if the person really leaves the app.
     */
    private static final long RESTORE_DELAY_MS = 45_000;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable delayedRestore = new Runnable() {
        @Override
        public void run() {
            restore();
        }
    };

    @Override
    protected void handleOnPause() {
        // Leaving the app (a call, home button, screen off): hand the phone
        // back, but not instantly.
        if (wanted) {
            handler.removeCallbacks(delayedRestore);
            handler.postDelayed(delayedRestore, RESTORE_DELAY_MS);
        }
    }

    @Override
    protected void handleOnResume() {
        // Back in the app while a presentation is still open: silence again.
        handler.removeCallbacks(delayedRestore);
        if (wanted) apply();
    }

    @Override
    protected void handleOnDestroy() {
        handler.removeCallbacks(delayedRestore);
        wanted = false;
        restore();
    }
}

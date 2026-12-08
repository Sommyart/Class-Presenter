package online.sommyartimagery.classpresenter;

import android.app.NotificationManager;
import android.app.role.RoleManager;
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
 * Keeps a presentation free of interruptions, and puts the phone's own settings
 * back afterwards.
 *
 * Silencing uses Android's "alarms only" mode (or "total silence" when the
 * person also wants alarms off). Android only lets an app change this after the
 * person allows "Do Not Disturb access" for the app in the phone's settings.
 *
 * Optionally it also declines incoming phone calls, using Android's call
 * screening role (see CallBlockService). The person grants that role once.
 */
@CapacitorPlugin(name = "DoNotDisturb")
public class DoNotDisturbPlugin extends Plugin {
    private static final String PREFS = "classpresenter_dnd";
    private static final String KEY_APPLIED = "applied";
    private static final String KEY_PREVIOUS = "previous_filter";
    private static final String KEY_BLOCK_UNTIL = "block_calls_until";

    /** Call blocking only counts while this time is in the future. */
    private static final long BLOCK_WINDOW_MS = 90_000;
    /** The window is topped up this often while presenting. */
    private static final long BLOCK_REFRESH_MS = 20_000;
    private static final int ROLE_REQUEST_CODE = 4711;

    /**
     * How long to keep the phone silent after the app is paused. A phone call
     * pauses the app the moment it arrives, and handing the phone back right
     * then made the call ring out loud. Waiting lets the call stay quiet, and
     * the phone still goes back to normal if the person really leaves the app.
     */
    private static final long RESTORE_DELAY_MS = 45_000;

    /** True between enable() and disable(): the web page wants silence. */
    private boolean wanted = false;
    private boolean silenceAlarms = false;
    private boolean blockCalls = false;

    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable delayedRestore = new Runnable() {
        @Override
        public void run() {
            stopBlocking();
            restore();
        }
    };

    /** Keeps the "decline calls" window open while a presentation is running. */
    private final Runnable blockRefresh = new Runnable() {
        @Override
        public void run() {
            if (wanted && blockCalls && callBlockGranted()) {
                openBlockWindow();
                handler.postDelayed(this, BLOCK_REFRESH_MS);
            }
        }
    };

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

    private boolean callBlockSupported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
    }

    private boolean callBlockGranted() {
        if (!callBlockSupported()) return false;
        try {
            RoleManager roles = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
            return roles != null && roles.isRoleHeld(RoleManager.ROLE_CALL_SCREENING);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Read by CallBlockService when a call comes in. Safe by design: it is only
     * true for a short window that the app keeps renewing, so if the app is
     * killed, calls go back to normal within a minute and a half.
     */
    public static boolean shouldBlockCalls(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return p.getLong(KEY_BLOCK_UNTIL, 0L) > System.currentTimeMillis();
    }

    private void openBlockWindow() {
        prefs().edit().putLong(KEY_BLOCK_UNTIL, System.currentTimeMillis() + BLOCK_WINDOW_MS).apply();
    }

    private void startBlocking() {
        handler.removeCallbacks(blockRefresh);
        if (wanted && blockCalls && callBlockGranted()) {
            openBlockWindow();
            handler.postDelayed(blockRefresh, BLOCK_REFRESH_MS);
        }
    }

    private void stopBlocking() {
        handler.removeCallbacks(blockRefresh);
        prefs().edit().putLong(KEY_BLOCK_UNTIL, 0L).apply();
    }

    /** Switches to alarms-only (or total silence), remembering what the phone was set to before. */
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
        nm.setInterruptionFilter(
            silenceAlarms
                ? NotificationManager.INTERRUPTION_FILTER_NONE
                : NotificationManager.INTERRUPTION_FILTER_ALARMS
        );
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
        result.put("callBlockSupported", callBlockSupported());
        result.put("callBlockGranted", callBlockGranted());
        return result;
    }

    @Override
    public void load() {
        // The app was closed or killed while silencing: undo it now.
        stopBlocking();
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

    /** Asks Android to let this app screen calls. The person confirms on a system screen. */
    @PluginMethod
    public void requestCallBlockAccess(PluginCall call) {
        if (!callBlockSupported()) {
            call.reject("This phone's Android version cannot block calls");
            return;
        }
        try {
            RoleManager roles = (RoleManager) getContext().getSystemService(Context.ROLE_SERVICE);
            Intent intent = roles.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING);
            getActivity().startActivityForResult(intent, ROLE_REQUEST_CODE);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the call blocking permission screen");
        }
    }

    @PluginMethod
    public void enable(PluginCall call) {
        wanted = true;
        silenceAlarms = Boolean.TRUE.equals(call.getBoolean("silenceAlarms", false));
        blockCalls = Boolean.TRUE.equals(call.getBoolean("blockCalls", false));
        handler.removeCallbacks(delayedRestore);
        apply();
        startBlocking();
        call.resolve(status());
    }

    @PluginMethod
    public void disable(PluginCall call) {
        wanted = false;
        handler.removeCallbacks(delayedRestore);
        stopBlocking();
        restore();
        call.resolve(status());
    }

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
        if (wanted) {
            apply();
            startBlocking();
        }
    }

    @Override
    protected void handleOnDestroy() {
        handler.removeCallbacks(delayedRestore);
        wanted = false;
        stopBlocking();
        restore();
    }
}

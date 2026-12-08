package online.sommyartimagery.classpresenter;

import android.telecom.Call;
import android.telecom.CallScreeningService;

/**
 * Declines incoming phone calls while a presentation is running, so the call
 * screen never covers the slides. Android only uses this after the person has
 * made ClassPresenter their call screening app. Outside a presentation it lets
 * every call through untouched.
 */
public class CallBlockService extends CallScreeningService {
    @Override
    public void onScreenCall(Call.Details details) {
        CallScreeningService.CallResponse.Builder response = new CallScreeningService.CallResponse.Builder();
        try {
            if (DoNotDisturbPlugin.shouldBlockCalls(getApplicationContext())) {
                response.setDisallowCall(true).setRejectCall(true);
            }
        } catch (Exception e) {
            // Never block a call because of an error here.
        }
        respondToCall(details, response.build());
    }
}

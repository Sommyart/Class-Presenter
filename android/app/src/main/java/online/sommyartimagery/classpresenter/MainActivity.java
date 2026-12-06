package online.sommyartimagery.classpresenter;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Custom plugins must be registered before the bridge starts.
        registerPlugin(DoNotDisturbPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

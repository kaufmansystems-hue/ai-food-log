package com.example.foodlog;

import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(AppInstallerPlugin.class);
        registerPlugin(HealthConnectPlugin.class);
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(ScalePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

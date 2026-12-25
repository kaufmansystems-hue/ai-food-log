package com.example.foodlog;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Health Connect opens this to show why the app asks for health data. It hands over to the public privacy page. */
public class PrivacyActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://ai-food-log.pages.dev/privacy.html")));
        finish();
    }
}

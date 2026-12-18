package io.github.hassanelgamal_eg.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.app.NotificationCompat;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;

/** Offline WebView and phone-level reminder scheduling. */
public class MainActivity extends Activity {
    private static final String URL = "file:///android_asset/www/index.html";
    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(250, 246, 238));
        getWindow().setNavigationBarColor(Color.rgb(250, 246, 238));
        getWindow().getDecorView().setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | (Build.VERSION.SDK_INT >= 26 ? android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // Bundled android_asset files still work; don't give the bridge arbitrary file/network access.
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setBlockNetworkLoads(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.addJavascriptInterface(new Bridge(), "AdhkarNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !URL.equals(request.getUrl().toString());
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        web.setBackgroundColor(Color.rgb(250, 246, 238));
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        setContentView(web);
        web.loadUrl(URL);
    }

    @Override protected void onResume() {
        super.onResume();
        Reminders.restore(this, false, false);
    }

    @Override protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("AdhkarNative");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private final class Bridge {
        @JavascriptInterface public void setFixedReminders(String json) {
            if (json == null || json.length() > 55000) return;
            Set<String> times = new HashSet<>();
            try {
                JSONArray a = new JSONArray(json);
                for (int i = 0; i < a.length(); i++) {
                    JSONObject t = a.optJSONObject(i);
                    if (t == null) continue;
                    int h = t.optInt("hour", -1), m = t.optInt("minute", -1);
                    if (h >= 0 && h < 24 && m >= 0 && m < 60) times.add(Integer.toString(h * 60 + m));
                }
            } catch (JSONException invalid) { return; }
            runOnUiThread(() -> Reminders.setFixed(MainActivity.this, times));
        }

        @JavascriptInterface public void setIntervalReminder(int minutes) {
            if (minutes < 0 || minutes > 1440) return;
            runOnUiThread(() -> Reminders.setInterval(MainActivity.this, minutes));
        }

        @JavascriptInterface public void cancelReminders() {
            runOnUiThread(() -> {
                Reminders.setFixed(MainActivity.this, new HashSet<>());
                Reminders.setInterval(MainActivity.this, 0);
            });
        }

        @JavascriptInterface public long nextIntervalAt() {
            return Reminders.prefs(MainActivity.this).getLong(Reminders.NEXT, 0);
        }

        @JavascriptInterface public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 31);
                }
            });
        }

        @JavascriptInterface public void openReminderSettings() {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                NotificationManager notifications = getSystemService(NotificationManager.class);
                if (notifications != null && !notifications.areNotificationsEnabled()) {
                    Intent settings = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    if (Build.VERSION.SDK_INT < 26) settings = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName()));
                    try { startActivity(settings); } catch (android.content.ActivityNotFoundException ignored) { }
                } else if (Build.VERSION.SDK_INT >= 31 && !Reminders.canExact(getApplicationContext())) {
                    try {
                        startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                Uri.parse("package:" + getPackageName())));
                    } catch (android.content.ActivityNotFoundException ignored) { }
                } else if (Build.VERSION.SDK_INT >= 26) {
                    Reminders.ensureChannel(MainActivity.this);
                    try {
                        startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                                .putExtra(Settings.EXTRA_CHANNEL_ID, Reminders.CHANNEL));
                    } catch (android.content.ActivityNotFoundException ignored) { }
                }
            });
        }
    }

    public static final class AlarmReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            if (!Reminders.ALARM_ACTION.equals(intent.getAction())) return;
            int slot = intent.getIntExtra("slot", -2);
            long due = intent.getLongExtra("due", 0);
            if (due <= 0 || System.currentTimeMillis() < due) return;
            if (slot == Reminders.INTERVAL) Reminders.fireInterval(context, due);
            else if (slot >= 0 && slot < 1440) Reminders.fireFixed(context, slot, due);
        }
    }

    public static final class RescheduleReceiver extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            String action = intent.getAction();
            if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                    || Intent.ACTION_TIMEZONE_CHANGED.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action)
                    || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
                boolean resetInterval = Intent.ACTION_TIME_CHANGED.equals(action);
                Reminders.restore(context, resetInterval, resetInterval || Intent.ACTION_TIMEZONE_CHANGED.equals(action));
            }
        }
    }

    private static final class Reminders {
        private static final String TAG = "AdhkarReminder";
        private static final String ALARM_ACTION = "io.github.hassanelgamal_eg.twa.REMINDER";
        private static final String FIXED = "fixed";
        private static final String MIN = "interval_minutes";
        private static final String NEXT = "interval_next";
        private static final int INTERVAL = -1;
        private static final int SHORT_INTERVAL_THRESHOLD = 15;
        private static final long MINUTE = 60_000L;
        private static final String CHANNEL = "salat_reminder_v1";
        private static final String TITLE = "صلّ على النبي ﷺ";
        private static final String BODY = "اللهم صل على محمد عدد ما ذكره الذاكرون وغفل عن ذكره الغافلون";
        private static final Handler handler = new Handler(Looper.getMainLooper());
        private static Runnable liveInterval;

        static SharedPreferences prefs(Context c) {
            return c.getSharedPreferences("adhkar_native_reminders", Context.MODE_PRIVATE);
        }

        static void setFixed(Context c, Set<String> times) {
            SharedPreferences p = prefs(c);
            Set<String> previous = p.getStringSet(FIXED, new HashSet<>());
            if (previous.equals(times)) return;
            SharedPreferences.Editor edit = p.edit().putStringSet(FIXED, times);
            for (String old : previous) if (!times.contains(old)) {
                int slot = Integer.parseInt(old);
                cancel(c, slot);
                edit.remove("fixed_" + slot);
            }
            edit.apply();
            for (String time : times) if (!previous.contains(time)) scheduleFixed(c, Integer.parseInt(time));
        }

        static void setInterval(Context c, int minutes) {
            SharedPreferences p = prefs(c);
            if (p.getInt(MIN, 0) == minutes) return;
            long due = minutes == 0 ? 0 : System.currentTimeMillis() + minutes * MINUTE;
            p.edit().putInt(MIN, minutes).putLong(NEXT, due).apply();
            if (minutes == 0) { cancel(c, INTERVAL); stopLive(); }
            else scheduleInterval(c, minutes, due);
        }

        static void restore(Context c, boolean resetInterval, boolean resetFixed) {
            SharedPreferences p = prefs(c);
            for (String time : p.getStringSet(FIXED, new HashSet<>())) {
                int slot = Integer.parseInt(time);
                long due = p.getLong("fixed_" + slot, 0);
                if (resetFixed || due < System.currentTimeMillis() - 5 * MINUTE) scheduleFixed(c, slot);
                else schedule(c, slot, due);
            }
            int minutes = p.getInt(MIN, 0);
            if (minutes == 0) return;
            long now = System.currentTimeMillis(), due = p.getLong(NEXT, 0);
            if (resetInterval || due == 0 || due < now - minutes * MINUTE) {
                due = now + minutes * MINUTE;
                p.edit().putLong(NEXT, due).apply();
            }
            scheduleInterval(c, minutes, due);
        }

        private static void scheduleFixed(Context c, int slot) {
            long now = System.currentTimeMillis();
            Calendar next = Calendar.getInstance();
            next.setTimeInMillis(now);
            setTime(next, slot);
            if (next.getTimeInMillis() <= now) {
                next.setTimeInMillis(now);
                next.add(Calendar.DAY_OF_YEAR, 1);
                setTime(next, slot);
            }
            long due = next.getTimeInMillis();
            prefs(c).edit().putLong("fixed_" + slot, due).apply();
            schedule(c, slot, due);
        }

        private static void setTime(Calendar day, int slot) {
            day.set(Calendar.HOUR_OF_DAY, slot / 60);
            day.set(Calendar.MINUTE, slot % 60);
            day.set(Calendar.SECOND, 0);
            day.set(Calendar.MILLISECOND, 0);
        }

        static void fireFixed(Context c, int slot, long due) {
            SharedPreferences p = prefs(c);
            if (!p.getStringSet(FIXED, new HashSet<>()).contains(Integer.toString(slot))
                    || p.getLong("fixed_" + slot, 0) != due) return;
            scheduleFixed(c, slot);
            notifyUser(c, slot);
        }

        static void fireInterval(Context c, long due) {
            SharedPreferences p = prefs(c);
            int minutes = p.getInt(MIN, 0);
            if (minutes == 0 || p.getLong(NEXT, 0) != due) return;
            long now = System.currentTimeMillis();
            if (now < due) { scheduleInterval(c, minutes, due); return; }
            long step = minutes * MINUTE;
            long next = due + ((now - due) / step + 1) * step;
            p.edit().putLong(NEXT, next).apply();
            scheduleInterval(c, minutes, next);
            notifyUser(c, INTERVAL);
        }

        private static void stopLive() {
            if (liveInterval != null) handler.removeCallbacks(liveInterval);
            liveInterval = null;
        }

        private static void scheduleInterval(Context c, int minutes, long due) {
            schedule(c, INTERVAL, due);
            stopLive();
            if (minutes < SHORT_INTERVAL_THRESHOLD) {
                Context app = c.getApplicationContext();
                liveInterval = () -> fireInterval(app, due);
                handler.postDelayed(liveInterval, Math.max(0L, due - System.currentTimeMillis()));
            }
        }

        static boolean canExact(Context c) {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            return am != null && (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
        }

        private static PendingIntent pending(Context c, int slot, long due, int flags) {
            Intent i = new Intent(c, AlarmReceiver.class).setAction(ALARM_ACTION)
                    .putExtra("slot", slot).putExtra("due", due);
            return PendingIntent.getBroadcast(c, slot + 100, i, PendingIntent.FLAG_IMMUTABLE | flags);
        }

        @SuppressLint("ScheduleExactAlarm")
        private static void schedule(Context c, int slot, long due) {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            if (am == null) return;
            // Replacement uses the same key. Create a new token so queued old alarms can't take new extras.
            cancel(c, slot);
            PendingIntent pi = pending(c, slot, due, PendingIntent.FLAG_UPDATE_CURRENT);
            if (canExact(c)) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due, pi);
                    return;
                } catch (SecurityException revoked) { /* permission may change between the check and scheduling */ }
            }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, due, pi);
        }

        private static void cancel(Context c, int slot) {
            AlarmManager am = c.getSystemService(AlarmManager.class);
            PendingIntent pi = pending(c, slot, 0, PendingIntent.FLAG_NO_CREATE);
            if (pi != null) {
                if (am != null) am.cancel(pi);
                pi.cancel();
            }
        }

        private static Uri sound(Context c) {
            return Uri.parse("android.resource://" + c.getPackageName() + "/raw/salat");
        }

        static void ensureChannel(Context c) {
            if (Build.VERSION.SDK_INT < 26) return;
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
            NotificationChannel nc = new NotificationChannel(CHANNEL, "تذكير الصلاة على النبي", NotificationManager.IMPORTANCE_HIGH);
            nc.setSound(sound(c), new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            nm.createNotificationChannel(nc);
        }

        private static void notifyUser(Context c, int slot) {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) return;
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm == null || !nm.areNotificationsEnabled()) return;
            ensureChannel(c);
            PendingIntent tap = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            NotificationCompat.Builder n = new NotificationCompat.Builder(c, CHANNEL)
                    .setSmallIcon(android.R.drawable.ic_popup_reminder)
                    .setContentTitle(TITLE).setContentText(BODY)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(BODY))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setContentIntent(tap).setAutoCancel(true);
            if (Build.VERSION.SDK_INT < 26) n.setSound(sound(c));
            try {
                nm.notify(1000 + slot, n.build());
                Log.i(TAG, "Posted notification for slot " + slot);
            } catch (SecurityException revoked) { Log.w(TAG, "Notification permission changed"); }
        }
    }
}

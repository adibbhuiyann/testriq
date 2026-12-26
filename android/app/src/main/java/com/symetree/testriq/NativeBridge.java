package com.symetree.testriq;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

/** window.TestriqNative — small helpers the web app uses when it runs inside the Android app. */
public class NativeBridge {
    private final MainActivity act;

    NativeBridge(MainActivity activity) {
        act = activity;
    }

    @JavascriptInterface
    public String info() {
        try {
            PackageInfo p = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
            JSONObject o = new JSONObject();
            o.put("platform", "android");
            o.put("package", act.getPackageName());
            o.put("versionName", p.versionName);
            o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            return o.toString();
        } catch (Exception e) {
            return "{\"platform\":\"android\"}";
        }
    }

    @JavascriptInterface
    public void openExternal(String url) {
        if (url == null) return;
        act.runOnUiThread(() -> act.openExternal(url));
    }

    /** Opens the Google / Facebook sign-in page in a browser tab. */
    @JavascriptInterface
    public void startAuth(String url) {
        if (url == null || !url.startsWith("https://")) return;
        act.runOnUiThread(() -> act.openAuthTab(url));
    }

    @JavascriptInterface
    public String takePendingAuth() {
        return act.takePendingAuth();
    }

    @JavascriptInterface
    public void clearPendingAuth() {
        act.clearPendingAuth();
    }

    @JavascriptInterface
    public void share(String title, String text) {
        act.runOnUiThread(() -> {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_SUBJECT, title == null ? "Testriq" : title);
            send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
            act.startActivity(Intent.createChooser(send, title == null ? "Share" : title));
        });
    }

    /** kind: "tap", "success", "error", "heavy". */
    @JavascriptInterface
    public void haptic(String kind) {
        Vibrator v = (Vibrator) act.getSystemService(android.content.Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                int effect;
                if ("success".equals(kind)) effect = VibrationEffect.EFFECT_TICK;
                else if ("error".equals(kind)) effect = VibrationEffect.EFFECT_DOUBLE_CLICK;
                else if ("heavy".equals(kind)) effect = VibrationEffect.EFFECT_HEAVY_CLICK;
                else effect = VibrationEffect.EFFECT_CLICK;
                v.vibrate(VibrationEffect.createPredefined(effect));
            } else if (Build.VERSION.SDK_INT >= 26) {
                long ms = "error".equals(kind) ? 60 : "heavy".equals(kind) ? 40 : 15;
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                v.vibrate("error".equals(kind) ? 60 : 15);
            }
        } catch (Exception ignored) {
        }
    }

    /** The page has painted its first screen: the opening screen can fade into it. */
    @JavascriptInterface
    public void appReady() {
        act.runOnUiThread(act::onWebReady);
    }

    @JavascriptInterface
    public void setTheme(boolean dark) {
        act.runOnUiThread(() -> act.applySystemBarAppearance(dark));
    }

    /** The colours the page shows under the status bar and under the navigation bar, as "#RRGGBB". */
    @JavascriptInterface
    public void setBars(boolean dark, String top, String bottom) {
        final int t;
        final int b;
        try {
            t = android.graphics.Color.parseColor(top) | 0xFF000000;
            b = android.graphics.Color.parseColor(bottom) | 0xFF000000;
        } catch (IllegalArgumentException | NullPointerException e) {
            setTheme(dark);
            return;
        }
        act.runOnUiThread(() -> act.setBars(dark, t, b));
    }

    @JavascriptInterface
    public void keepAwake(boolean on) {
        act.runOnUiThread(() -> act.setKeepAwake(on));
    }

    @JavascriptInterface
    public boolean notificationsAllowed() {
        android.app.NotificationManager nm = act.getSystemService(android.app.NotificationManager.class);
        boolean enabled = nm == null || nm.areNotificationsEnabled();
        if (Build.VERSION.SDK_INT < 33) return enabled;
        return enabled && act.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Opens the system page where Testriq's notifications can be switched on. */
    @JavascriptInterface
    public void openNotificationSettings() {
        act.runOnUiThread(act::openNotificationSettings);
    }

    /** Opens the battery settings, so reminders are not blocked by battery optimisation. */
    @JavascriptInterface
    public void openBatterySettings() {
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Exception e) {
                openAppSettings();
            }
        });
    }

    /** {"allowed":…, "daily":…, "nextDaily":…, "lastPosted":…, "batteryOptimised":…} */
    @JavascriptInterface
    public String reminderStatus() {
        return Reminders.status(act, notificationsAllowed());
    }

    /** Name, target band and the last practice day (yyyy-MM-dd) make reminders personal and relevant. */
    @JavascriptInterface
    public void setProfile(String name, String target, String lastPracticeDay) {
        Reminders.prefs(act).edit()
                .putString("name", name == null ? "" : name.trim())
                .putString("target", target == null ? "" : target.trim())
                .putString("lastPractice", lastPracticeDay == null ? "" : lastPracticeDay)
                .apply();
    }

    // ------------------------------------------------------------ backup of the learner's data

    /** Keeps a copy of the account and progress where Android's backup service saves it. */
    @JavascriptInterface
    public boolean backupSave(String json) {
        return Backup.save(act, json);
    }

    /** The copy restored by Android after the app was reinstalled ("" when there is none). */
    @JavascriptInterface
    public String backupLoad() {
        return Backup.load(act);
    }

    @JavascriptInterface
    public String backupInfo() {
        return Backup.info(act);
    }

    @JavascriptInterface
    public void backupClear() {
        Backup.clear(act);
    }

    /** Saves a text file (e.g. a progress backup) wherever the learner chooses. */
    @JavascriptInterface
    public void saveFile(String name, String mime, String text) {
        act.runOnUiThread(() -> act.saveFile(name, mime, text));
    }

    @JavascriptInterface
    public void requestNotifications() {
        act.runOnUiThread(act::requestNotifications);
    }

    /** Daily study reminder at hour:minute (device time). */
    @JavascriptInterface
    public void setReminder(boolean enabled, int hour, int minute, String title, String body) {
        Reminders.save(act, enabled, hour, minute, title, body);
        Reminders.schedule(act);
    }

    /**
     * Smart reminders shown while the app is closed. json = [{"at": epochMillis, "title": "...", "body": "..."}].
     * They are scheduled when the app goes to the background and cancelled when it is opened again.
     */
    @JavascriptInterface
    public void setNudges(String json) {
        Reminders.saveNudges(act, json);
        if (!act.resumedNow) Reminders.scheduleNudges(act);
    }

    /** Study days for the daily reminder: bit 0 is Sunday ... bit 6 is Saturday (127 = every day). */
    @JavascriptInterface
    public void setReminderDays(int mask) {
        Reminders.saveDays(act, mask);
    }

    /**
     * Reminders for a chosen test at a chosen time.
     * json = [{"at": epochMillis, "title": "...", "body": "...", "open": "test/<id>"}]; a tap opens that test.
     */
    @JavascriptInterface
    public void setTestReminders(String json) {
        Reminders.saveTests(act, json);
        Reminders.scheduleTests(act);
    }

    /** What the home-screen widgets show; see {@link Widgets}. */
    @JavascriptInterface
    public void setWidgetData(String json) {
        Widgets.save(act.getApplicationContext(), json);
    }

    /** Shows a sample reminder right away so people can check notifications work. */
    @JavascriptInterface
    public void testNotification(String title, String body) {
        android.content.Intent i = new android.content.Intent(act, ReminderReceiver.class)
                .setAction(Reminders.ACTION_NUDGE).putExtra("i", 5).putExtra("title", title).putExtra("body", body);
        act.sendBroadcast(i);
    }

    @JavascriptInterface
    public void rateApp() {
        act.runOnUiThread(() -> {
            String pkg = act.getPackageName();
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Exception e) {
                act.openExternal("https://play.google.com/store/apps/details?id=" + pkg);
            }
        });
    }

    @JavascriptInterface
    public void openAppSettings() {
        act.runOnUiThread(() -> {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + act.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
        });
    }

    @JavascriptInterface
    public void closeApp() {
        act.runOnUiThread(() -> act.moveTaskToBack(true));
    }
}

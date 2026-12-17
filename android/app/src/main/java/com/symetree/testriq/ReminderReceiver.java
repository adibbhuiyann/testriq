package com.symetree.testriq;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

/** Shows study reminders and restores them after a reboot or app update. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (Reminders.ACTION_NUDGE.equals(action)) {
            long at = intent.getLongExtra("at", 0);
            if (!Reminders.wasDelivered(context, at)) {
                post(context, 2000 + intent.getIntExtra("i", 0), intent.getStringExtra("title"), intent.getStringExtra("body"), at);
            }
            return;
        }
        if (Reminders.ACTION_TEST.equals(action)) {
            long at = intent.getLongExtra("at", 0);
            if (!Reminders.wasDelivered(context, at)) {
                post(context, 3000 + intent.getIntExtra("i", 0), intent.getStringExtra("title"), intent.getStringExtra("body"), at,
                        intent.getStringExtra("open"));
            }
            return;
        }
        if (Reminders.ACTION_FIRE.equals(action)) showDaily(context);
        Reminders.schedule(context);
        if (!Reminders.ACTION_FIRE.equals(action)) Reminders.scheduleTests(context); // after reboot / update
        NudgeJobService.schedule(context);
        if (!Reminders.ACTION_FIRE.equals(action)) Reminders.scheduleNudges(context); // after reboot / update
    }

    /** The daily reminder; skipped when the learner has already practised today. */
    static void showDaily(Context c) {
        SharedPreferences p = Reminders.prefs(c);
        if (!p.getBoolean("enabled", false)) return;
        String today = Reminders.today();
        if (today.equals(p.getString("dailyFired", ""))) return;
        p.edit().putString("dailyFired", today).apply();
        if (Reminders.practisedToday(c) || !Reminders.studyDay(c)) return;
        String title = p.getString("title", "Time for today's practice");
        String body = p.getString("body", "A focused 15 minutes keeps your band moving up.");
        // with a test date, the reminder counts down and names the next task on today's plan
        Widgets.State s = Widgets.read(c);
        if (s.hasExam() && s.daysLeft() > 0) {
            int left = s.daysLeft();
            title = left + (left == 1 ? " day" : " days") + " to " + (s.exam.isEmpty() ? "your test" : s.exam);
            body = s.planToday && !s.next.isEmpty()
                    ? "Next on today's plan: " + s.next + ". Tap to start."
                    : "Open today's plan and keep your preparation on track.";
        }
        post(c, 1001, title, body, 0, "home");
    }

    static void post(Context c, int id, String title, String body, long at) {
        post(c, id, title, body, at, null);
    }

    /** Shows a reminder; with {@code open} ("test/<id>") a tap goes straight to that screen. */
    @SuppressWarnings("deprecation")
    static void post(Context c, int id, String title, String body, long at, String open) {
        if (title == null || title.isEmpty()) return;
        if (body == null) body = "";
        if (Build.VERSION.SDK_INT >= 33
                && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        Reminders.ensureChannel(c);
        PendingIntent pi;
        if (open != null && !open.isEmpty()) {
            pi = Widgets.open(c, open, id);
        } else {
            Intent launch = new Intent(c, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            pi = PendingIntent.getActivity(c, 8, launch,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, Reminders.CHANNEL)
                : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_testriq)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(0xFF0E7490)
                .setAutoCancel(true)
                .setShowWhen(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentIntent(pi);
        nm.notify(id, b.build());
        Reminders.markPosted(c, at);
    }
}

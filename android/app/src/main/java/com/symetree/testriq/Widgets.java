package com.symetree.testriq;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * The five home-screen widgets. The page sends a small summary (test date, practice days, today's plan);
 * everything that depends on the clock (Tiq's face, days left, the streak, the word) is worked out here,
 * so the widgets stay right through the day without opening the app.
 */
final class Widgets {
    static final String EXTRA_OPEN = "open";
    static final String ACTION_NEXT_WORD = "com.symetree.testriq.NEXT_WORD";
    private static final String PREFS = "testriq_widgets";
    private static final long DAY_MS = 24L * 60 * 60 * 1000;

    private Widgets() {
    }

    // ------------------------------------------------------------ data

    static void save(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", json == null ? "{}" : json).apply();
        updateAll(c);
    }

    private static JSONObject data(Context c) {
        try {
            return new JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Local calendar day as a whole number, so two dates can be subtracted. */
    static long dayNumber(Calendar cal) {
        long local = cal.getTimeInMillis() + cal.get(Calendar.ZONE_OFFSET) + cal.get(Calendar.DST_OFFSET);
        return Math.floorDiv(local, DAY_MS);
    }

    /** "2026-12-17" to a day number, or Long.MIN_VALUE when it is not a date. */
    static long dayNumber(String ymd) {
        if (ymd == null) return Long.MIN_VALUE;
        String[] p = ymd.trim().split("-");
        if (p.length != 3) return Long.MIN_VALUE;
        try {
            Calendar cal = Calendar.getInstance();
            cal.clear();
            cal.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]), 12, 0, 0);
            return dayNumber(cal);
        } catch (NumberFormatException e) {
            return Long.MIN_VALUE;
        }
    }

    /** What the widgets need, read once per update. */
    static final class State {
        String name = "";
        String exam = "";
        long examDay = Long.MIN_VALUE;
        long today;
        int hour;
        int weekday;
        boolean hasData;
        boolean practised;
        int streak;
        int away = -1;
        int testsToday;
        int firstMinute = -1;
        int done;
        int total;
        String next = "";
        boolean planToday;
        final Set<Long> days = new HashSet<>();

        boolean hasExam() {
            return examDay != Long.MIN_VALUE;
        }

        int daysLeft() {
            return (int) (examDay - today);
        }
    }

    static State read(Context c) {
        JSONObject d = data(c);
        State s = new State();
        Calendar now = Calendar.getInstance();
        s.today = dayNumber(now);
        s.hour = now.get(Calendar.HOUR_OF_DAY);
        s.weekday = now.get(Calendar.DAY_OF_WEEK);
        s.hasData = d.has("days");
        s.name = d.optString("name", "");
        s.exam = d.optString("exam", "");
        s.examDay = dayNumber(d.optString("examDate", ""));
        JSONArray days = d.optJSONArray("days");
        if (days != null) {
            for (int i = 0; i < days.length(); i++) {
                long n = dayNumber(days.optString(i, ""));
                if (n != Long.MIN_VALUE) s.days.add(n);
            }
        }
        s.practised = s.days.contains(s.today);
        long from = s.practised ? s.today : s.today - 1;
        while (s.days.contains(from - s.streak)) s.streak++;
        long last = Long.MIN_VALUE;
        for (long n : s.days) if (n <= s.today && n > last) last = n;
        if (last != Long.MIN_VALUE) s.away = (int) (s.today - last);
        // counts made for another day are stale after midnight
        boolean sameDay = dayNumber(d.optString("planDay", "")) == s.today;
        s.planToday = sameDay;
        if (sameDay) {
            s.testsToday = d.optInt("testsToday", 0);
            s.firstMinute = d.optInt("firstMinute", -1);
            s.done = d.optInt("done", 0);
            s.total = d.optInt("total", 0);
            s.next = d.optString("next", "");
        }
        return s;
    }

    // ------------------------------------------------------------ updates

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return;
        Class<?>[] all = {BuddyWidget.class, CountdownWidget.class, PlanWidget.class, StreakWidget.class, WordWidget.class};
        for (Class<?> k : all) {
            try {
                int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
                if (ids != null && ids.length > 0) update(c, m, ids, k);
            } catch (RuntimeException ignored) {
                // a launcher that is restarting can refuse for a moment; the next update catches up
            }
        }
    }

    static void update(Context c, AppWidgetManager m, int[] ids, Class<?> kind) {
        State s = read(c);
        RemoteViews v;
        if (kind == BuddyWidget.class) v = buddy(c, s);
        else if (kind == CountdownWidget.class) v = countdown(c, s);
        else if (kind == PlanWidget.class) v = plan(c, s);
        else if (kind == StreakWidget.class) v = streak(c, s);
        else v = word(c, s);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    /** Opens the app on a screen: "home", "settings" or "test/<id>". */
    static PendingIntent open(Context c, String path, int request) {
        Intent i = new Intent(c, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse("testriq://open/" + path))
                .putExtra(EXTRA_OPEN, path)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, request, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static String plural(int n, String one, String many) {
        return n == 1 ? one : many;
    }

    // ------------------------------------------------------------ Tiq, twenty faces

    /** The face and the line Tiq says, first match wins. */
    static String[] reaction(State s) {
        String hi = s.name.isEmpty() ? "" : ", " + s.name;
        int left = s.hasExam() ? s.daysLeft() : Integer.MIN_VALUE;
        boolean weekend = s.weekday == Calendar.SATURDAY || s.weekday == Calendar.SUNDAY;
        if (!s.hasData || s.days.isEmpty()) return new String[]{"wave", "Hi" + hi + "! Tap for your first test."};
        if (left == 0) return new String[]{"party", "Test day! You've got this."};
        if (s.hour >= 23 || s.hour < 5) {
            return s.practised ? new String[]{"sleepy", "Good night. Great work today."}
                    : new String[]{"sleepy", "Zzz... practise tomorrow?"};
        }
        if (s.practised) {
            if (s.streak >= 30) return new String[]{"trophy", s.streak + " days in a row. Legend!"};
            if (s.total > 0 && s.done >= s.total) return new String[]{"excited", "Today's plan is done!"};
            if (s.testsToday >= 5) return new String[]{"tired", s.testsToday + " tests today! Rest a bit."};
            if (s.streak >= 7) return new String[]{"proud", s.streak + "-day streak! Keep it lit."};
            if (left > 0 && left <= 7) return new String[]{"focused", left + plural(left, " day", " days") + " left. Stay sharp."};
            if (s.firstMinute >= 0 && s.firstMinute < 9 * 60) return new String[]{"cool", "Done before 9am. Cool."};
            if (weekend) return new String[]{"love", "Weekend practice? Love it."};
            return new String[]{"happy", "Nice work today" + hi + "!"};
        }
        if (s.away >= 7) return new String[]{"grumpy", s.away + " days away? Hmph."};
        if (s.away >= 3) return new String[]{"crying", s.away + " days... I miss you."};
        if (s.away == 2) return new String[]{"sad", "We missed you yesterday."};
        if (left > 0 && left <= 7) return new String[]{"nervous", "Test in " + left + plural(left, " day", " days") + ". Practise?"};
        if (s.hour >= 21 && s.streak >= 2) return new String[]{"shocked", "Your " + s.streak + "-day streak ends tonight!"};
        if (s.hour >= 18 && s.streak >= 1) return new String[]{"worried", "Save your streak today!"};
        if (s.hour < 12) return new String[]{"wink", "Morning" + hi + "! 15 minutes?"};
        if (s.hour < 17) return new String[]{"thinking", s.next.isEmpty() ? "What shall we practise?" : "Next: " + s.next};
        return new String[]{"calm", "Small steps. One test tonight?"};
    }

    static int face(String key) {
        switch (key) {
            case "happy": return R.drawable.tiq_happy;
            case "excited": return R.drawable.tiq_excited;
            case "proud": return R.drawable.tiq_proud;
            case "trophy": return R.drawable.tiq_trophy;
            case "party": return R.drawable.tiq_party;
            case "love": return R.drawable.tiq_love;
            case "cool": return R.drawable.tiq_cool;
            case "thinking": return R.drawable.tiq_thinking;
            case "focused": return R.drawable.tiq_focused;
            case "nervous": return R.drawable.tiq_nervous;
            case "worried": return R.drawable.tiq_worried;
            case "shocked": return R.drawable.tiq_shocked;
            case "sad": return R.drawable.tiq_sad;
            case "crying": return R.drawable.tiq_crying;
            case "grumpy": return R.drawable.tiq_grumpy;
            case "sleepy": return R.drawable.tiq_sleepy;
            case "tired": return R.drawable.tiq_tired;
            case "wink": return R.drawable.tiq_wink;
            case "calm": return R.drawable.tiq_calm;
            default: return R.drawable.tiq_wave;
        }
    }

    private static RemoteViews buddy(Context c, State s) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_buddy);
        String[] r = reaction(s);
        v.setImageViewResource(R.id.w_face, face(r[0]));
        v.setTextViewText(R.id.w_msg, r[1]);
        if (s.streak > 0) {
            v.setViewVisibility(R.id.w_streak_row, View.VISIBLE);
            v.setTextViewText(R.id.w_streak, s.streak + plural(s.streak, " day", " days"));
        } else {
            v.setViewVisibility(R.id.w_streak_row, View.GONE);
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "home", 601));
        return v;
    }

    // ------------------------------------------------------------ countdown

    private static RemoteViews countdown(Context c, State s) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_countdown);
        int left = s.hasExam() ? s.daysLeft() : -1;
        if (s.hasExam() && left > 0) {
            Calendar when = Calendar.getInstance();
            when.add(Calendar.DAY_OF_YEAR, left);
            v.setTextViewText(R.id.w_exam, s.exam.isEmpty() ? "Your test" : s.exam);
            v.setTextViewText(R.id.w_days, String.valueOf(left));
            v.setTextViewText(R.id.w_label, plural(left, "day to go", "days to go"));
            v.setTextViewText(R.id.w_date, new SimpleDateFormat("EEE d MMM", Locale.getDefault()).format(when.getTime()));
        } else if (s.hasExam() && left == 0) {
            v.setTextViewText(R.id.w_exam, s.exam.isEmpty() ? "Your test" : s.exam);
            v.setTextViewText(R.id.w_days, "Today");
            v.setTextViewText(R.id.w_label, "Good luck!");
            v.setTextViewText(R.id.w_date, "Eat well and arrive early.");
        } else {
            v.setTextViewText(R.id.w_exam, "Test countdown");
            v.setTextViewText(R.id.w_days, c.getString(R.string.widget_dash));
            v.setTextViewText(R.id.w_label, s.hasExam() ? "Set your next test date" : "Set your test date");
            v.setTextViewText(R.id.w_date, "Tap to choose it");
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "home", 602));
        return v;
    }

    // ------------------------------------------------------------ today's plan

    private static RemoteViews plan(Context c, State s) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_plan);
        if (s.total > 0) {
            boolean all = s.done >= s.total;
            v.setTextViewText(R.id.w_count, s.done + " of " + s.total + " done");
            v.setProgressBar(R.id.w_bar, 100, Math.round(100f * Math.min(s.done, s.total) / s.total), false);
            v.setTextViewText(R.id.w_next_label, all ? "Finished" : "Next up");
            v.setTextViewText(R.id.w_next, all ? "All done for today. See you tomorrow." : (s.next.isEmpty() ? "Open your plan" : s.next));
            v.setTextViewText(R.id.w_go, all ? "Open" : "Start");
        } else {
            v.setTextViewText(R.id.w_count, "");
            v.setProgressBar(R.id.w_bar, 100, 0, false);
            v.setTextViewText(R.id.w_next_label, s.planToday ? "No plan yet" : "Today");
            v.setTextViewText(R.id.w_next, s.planToday || !s.hasData ? c.getString(R.string.widget_plan_empty) : "Open Testriq to load today's plan.");
            v.setTextViewText(R.id.w_go, c.getString(R.string.widget_open));
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "home", 603));
        return v;
    }

    // ------------------------------------------------------------ streak and week

    private static final int[] DOTS = {R.id.w_d0, R.id.w_d1, R.id.w_d2, R.id.w_d3, R.id.w_d4, R.id.w_d5, R.id.w_d6};
    private static final int[] LABELS = {R.id.w_l0, R.id.w_l1, R.id.w_l2, R.id.w_l3, R.id.w_l4, R.id.w_l5, R.id.w_l6};

    private static RemoteViews streak(Context c, State s) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_streak);
        v.setTextViewText(R.id.w_num, String.valueOf(s.streak));
        v.setTextViewText(R.id.w_unit, plural(s.streak, "day streak", "day streak"));
        v.setTextViewText(R.id.w_sub, s.practised ? "Done for today. Nice."
                : s.streak > 0 ? "Practise today to keep it going" : "One test today starts a new streak");
        SimpleDateFormat narrow = new SimpleDateFormat("EEEEE", Locale.getDefault());
        Calendar cal = Calendar.getInstance();
        cal.add(Calendar.DAY_OF_YEAR, -6);
        for (int i = 0; i < 7; i++) {
            long n = s.today - 6 + i;
            boolean on = s.days.contains(n);
            int dot = on ? R.drawable.w_dot_on : (i == 6 ? R.drawable.w_dot_today : R.drawable.w_dot_off);
            v.setImageViewResource(DOTS[i], dot);
            v.setTextViewText(LABELS[i], narrow.format(cal.getTime()));
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        v.setOnClickPendingIntent(R.id.w_root, open(c, "home", 604));
        return v;
    }

    // ------------------------------------------------------------ word of the day

    /** word, part of speech, meaning, example */
    private static final String[][] WORDS = {
            {"mitigate", "verb", "to make something bad less serious", "Planting trees can mitigate the effects of flooding."},
            {"prevalent", "adjective", "common or widespread at a particular time", "Online shopping is now prevalent among young adults."},
            {"substantial", "adjective", "large in amount or importance", "The new law led to a substantial fall in crime."},
            {"advocate", "verb", "to publicly support an idea or plan", "Many doctors advocate a shorter working week."},
            {"detrimental", "adjective", "causing harm or damage", "Too much screen time is detrimental to sleep."},
            {"feasible", "adjective", "possible and practical to do", "A four-day school week is not feasible for every city."},
            {"alleviate", "verb", "to make pain or a problem easier to bear", "Free buses could alleviate traffic in the centre."},
            {"inevitable", "adjective", "certain to happen and impossible to avoid", "Some job losses are inevitable as technology improves."},
            {"diminish", "verb", "to become or make something smaller", "Interest in the sport diminished after the scandal."},
            {"comprehensive", "adjective", "including all or almost all details", "The report gives a comprehensive view of the problem."},
            {"fluctuate", "verb", "to rise and fall in an irregular way", "Sales fluctuated between 2010 and 2015."},
            {"crucial", "adjective", "extremely important for success", "Sleep is crucial before an exam."},
            {"enhance", "verb", "to improve the quality or value of something", "Reading widely can enhance your vocabulary."},
            {"phenomenon", "noun", "something that exists and can be seen or studied", "Working from home became a global phenomenon."},
            {"undermine", "verb", "to make something weaker, often slowly", "Fake news can undermine trust in the media."},
            {"consequently", "adverb", "as a result", "Prices rose; consequently, fewer people travelled."},
            {"reluctant", "adjective", "not willing to do something", "Older people are often reluctant to change banks."},
            {"sustainable", "adjective", "able to continue without harming the environment", "Cities need sustainable ways to produce energy."},
            {"incentive", "noun", "something that encourages a person to act", "Tax cuts are an incentive for small businesses."},
            {"disparity", "noun", "a large difference between things", "There is a wide disparity between rural and urban incomes."},
            {"plummet", "verb", "to fall very quickly and suddenly", "The number of visitors plummeted in 2020."},
            {"widespread", "adjective", "found or happening in many places", "There is widespread concern about plastic waste."},
            {"vital", "adjective", "absolutely necessary", "Clean water is vital for public health."},
            {"accumulate", "verb", "to gather or collect over time", "Plastic accumulates in the oceans every year."},
            {"controversial", "adjective", "causing strong public disagreement", "Testing on animals remains a controversial issue."},
            {"facilitate", "verb", "to make an action or process easier", "The internet facilitates learning at home."},
            {"profound", "adjective", "very great or intense", "The invention had a profound effect on daily life."},
            {"adequate", "adjective", "enough or good enough for a purpose", "Many schools lack adequate funding."},
            {"exacerbate", "verb", "to make a bad situation worse", "Cutting bus routes could exacerbate pollution."},
            {"notable", "adjective", "worth noticing; important", "The most notable change was in female employment."},
            {"conversely", "adverb", "in an opposite way", "Cities grew; conversely, villages lost people."},
            {"tangible", "adjective", "real and possible to see or measure", "The scheme brought tangible benefits to farmers."},
            {"obsolete", "adjective", "no longer used because something newer exists", "Paper maps are almost obsolete."},
            {"steadily", "adverb", "gradually and evenly", "The figure rose steadily over the decade."},
            {"inclination", "noun", "a feeling that makes you want to do something", "Teenagers have little inclination to cook."},
            {"compelling", "adjective", "very convincing or interesting", "There is compelling evidence for the link."},
            {"allocate", "verb", "to give something to a person or purpose", "Governments should allocate more money to parks."},
            {"versatile", "adjective", "able to be used in many ways", "English is a versatile skill for any career."},
            {"deteriorate", "verb", "to become worse over time", "Air quality deteriorated in the winter months."},
            {"pivotal", "adjective", "central and very important", "Teachers play a pivotal role in a child's life."},
    };

    static void nextWord(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        p.edit().putInt("wordShift", p.getInt("wordShift", 0) + 1).apply();
        updateAll(c);
    }

    private static RemoteViews word(Context c, State s) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_word);
        int shift = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("wordShift", 0);
        int i = (int) Math.floorMod(s.today * 7 + shift, (long) WORDS.length);
        String[] w = WORDS[i];
        v.setTextViewText(R.id.w_word, w[0]);
        v.setTextViewText(R.id.w_type, w[1]);
        v.setTextViewText(R.id.w_meaning, w[2]);
        v.setTextViewText(R.id.w_example, "\u201C" + w[3] + "\u201D");
        Intent next = new Intent(c, WordWidget.class).setAction(ACTION_NEXT_WORD);
        PendingIntent pi = PendingIntent.getBroadcast(c, 605, next, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        return v;
    }
}

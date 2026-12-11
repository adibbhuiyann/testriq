package com.symetree.testriq;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.animation.Interpolator;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The opening screen. Android draws it on the very first frame, so there is no blank flash
 * while the app's screens load underneath it. It is kept plain on purpose: the wordmark,
 * the exams it covers and a thin loading line on the brand navy, the same as the web version.
 */
final class SplashOverlay extends FrameLayout {
    static final int BG = 0xFF0B1230;

    /** cubic-bezier(.2,.8,.2,1): the app's standard easing. */
    private static final Interpolator EASE = new PathInterpolator(0.2f, 0.8f, 0.2f, 1f);
    /** CSS "ease", used for the fade into the app. */
    private static final Interpolator FADE = new PathInterpolator(0.25f, 0.1f, 0.25f, 1f);

    private final float dp;
    private final View logo;
    private final View[] lines;
    private final View loading;
    private ValueAnimator pulse;
    private boolean leaving;

    SplashOverlay(Context c) {
        super(c);
        dp = getResources().getDisplayMetrics().density;
        setBackgroundColor(BG);
        setClickable(true); // nothing underneath can be tapped until the app is ready
        setContentDescription("Testriq is opening");

        LinearLayout column = new LinearLayout(c);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = px(25);
        column.setPadding(pad, pad, pad, pad);
        column.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        addView(column, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));

        // Wordmark: height clamp(64dp, 17% of the screen width, 104dp), like the web version.
        float screenWidthDp = getResources().getDisplayMetrics().widthPixels / dp;
        int h = px(Math.max(64f, Math.min(104f, screenWidthDp * 0.17f)));
        int w = Math.round(h * (334.3f / 113.0f));
        logo = new Wordmark(c);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(w, h);
        lp.bottomMargin = px(22);
        column.addView(logo, lp);

        TextView tag = text(c, "IELTS · SAT · PTE", 12.48f, 0xFF8F9CCC, 0.42f, true);
        column.addView(tag, rowParams(18.72f, 6f));
        TextView by = text(c, "BY SYMETREE", 11.2f, 0xFFB8C6E4, 0.3f, false);
        column.addView(by, rowParams(16.8f, 45f));

        loading = new View(c);
        loading.setBackground(new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{0x00CBD6FF, 0xFFCBD6FF, 0x00CBD6FF}));
        column.addView(loading, new LinearLayout.LayoutParams(px(54), px(2)));

        lines = new View[]{tag, by, loading};

        // starting state (the first frame matches the system launch colour exactly)
        logo.setAlpha(0f);
        logo.setScaleX(0.94f);
        logo.setScaleY(0.94f);
        for (View v : lines) v.setAlpha(0f);
    }

    /** A short fade in. The page is usually ready about a second later. */
    void start() {
        logo.animate().alpha(1f).scaleX(1f).scaleY(1f)
                .setDuration(400).setInterpolator(EASE).withLayer().start();
        for (View v : lines) {
            v.animate().alpha(1f).setStartDelay(120).setDuration(400).setInterpolator(EASE).start();
        }

        // a soft pulse on the loading line, for the times the app takes longer to get ready
        pulse = ValueAnimator.ofFloat(1f, 0.35f);
        pulse.setStartDelay(650);
        pulse.setDuration(650);
        pulse.setRepeatCount(ValueAnimator.INFINITE);
        pulse.setRepeatMode(ValueAnimator.REVERSE);
        pulse.setInterpolator(FADE);
        pulse.addUpdateListener(a -> loading.setAlpha((float) a.getAnimatedValue()));
        pulse.start();
    }

    /** Fades into the app. {@code halfway} runs mid-fade, {@code done} once the screen is gone. */
    void finish(Runnable halfway, Runnable done) {
        if (leaving) return;
        leaving = true;
        setClickable(false);
        if (pulse != null) pulse.cancel();
        boolean motion = Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled();
        if (!motion) {
            // animations are switched off on this phone: go straight to the app
            halfway.run();
            done.run();
            return;
        }
        postDelayed(halfway, 150);
        animate().alpha(0f).setDuration(300).setInterpolator(FADE).withLayer()
                .withEndAction(done).start();
    }

    @Override
    protected void onDetachedFromWindow() {
        if (pulse != null) pulse.cancel();
        super.onDetachedFromWindow();
    }

    // ------------------------------------------------------------------ helpers

    private int px(float v) {
        return Math.round(v * dp);
    }

    private LinearLayout.LayoutParams rowParams(float heightDp, float marginBottomDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, px(heightDp));
        lp.bottomMargin = px(marginBottomDp);
        return lp;
    }

    private static TextView text(Context c, String s, float sizeDp, int color, float spacing, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_DIP, sizeDp);
        t.setTextColor(color);
        t.setLetterSpacing(spacing);
        t.setIncludeFontPadding(false);
        t.setSingleLine(true);
        t.setGravity(Gravity.CENTER);
        if (bold) {
            t.setTypeface(Build.VERSION.SDK_INT >= 28
                    ? Typeface.create(Typeface.DEFAULT, 700, false)
                    : Typeface.DEFAULT_BOLD);
        }
        return t;
    }

    /** The wordmark, drawn at exactly the size it is given. */
    private static final class Wordmark extends View {
        private final Drawable mark;

        Wordmark(Context c) {
            super(c);
            mark = c.getDrawable(R.drawable.splash_wordmark);
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            if (mark != null) mark.setBounds(0, 0, w, h);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            if (mark != null) mark.draw(canvas);
        }
    }
}

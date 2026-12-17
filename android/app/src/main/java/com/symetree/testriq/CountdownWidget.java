package com.symetree.testriq;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Home-screen widget; the drawing lives in {@link Widgets}. */
public class CountdownWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Widgets.update(context, manager, ids, CountdownWidget.class);
    }
}

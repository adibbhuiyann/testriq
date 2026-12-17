package com.symetree.testriq;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;

/** Word of the day; a tap shows another word. The drawing lives in {@link Widgets}. */
public class WordWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        Widgets.update(context, manager, ids, WordWidget.class);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && Widgets.ACTION_NEXT_WORD.equals(intent.getAction())) Widgets.nextWord(context);
    }
}

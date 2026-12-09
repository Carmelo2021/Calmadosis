package com.calmadosis.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.widget.RemoteViews;

/**
 * 2x2 Android Home Screen Widget displaying the patient's next medication reminder
 * and a clear visual of the pill (shape + color). Tapping opens CalmaDosis directly.
 */
public class NextDoseWidgetProvider extends AppWidgetProvider {

    public static final String PREFS_NAME = "CalmaDosisWidget";
    public static final String KEY_HAS_DOSE = "hasDose";
    public static final String KEY_MED_NAME = "medicationName";
    public static final String KEY_DOSAGE = "dosageLabel";
    public static final String KEY_TIME = "time";
    public static final String KEY_EYEBROW = "eyebrow";
    public static final String KEY_STATUS = "status";
    public static final String KEY_SHAPE = "shape";
    public static final String KEY_COLOR = "color";
    public static final String KEY_TOTAL_COUNT = "totalCount";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, NextDoseWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(component);
        if (ids != null && ids.length > 0) {
            for (int id : ids) {
                updateSingleWidget(context, manager, id);
            }
        }
    }

    private static void updateSingleWidget(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean hasDose = prefs.getBoolean(KEY_HAS_DOSE, false);
        int totalCount = prefs.getInt(KEY_TOTAL_COUNT, -1);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_next_dose);

        if (hasDose) {
            String medName = prefs.getString(KEY_MED_NAME, "CalmaDosis");
            String dosage = prefs.getString(KEY_DOSAGE, "1 pastilla");
            String time = prefs.getString(KEY_TIME, "--:--");
            String eyebrow = prefs.getString(KEY_EYEBROW, "Próxima");
            String status = prefs.getString(KEY_STATUS, "upcoming");
            String shape = prefs.getString(KEY_SHAPE, "round");
            String color = prefs.getString(KEY_COLOR, "teal");

            views.setTextViewText(R.id.widget_status_badge, shortenStatus(eyebrow, status));
            views.setTextViewText(R.id.widget_time, time);
            views.setTextViewText(R.id.widget_med_name, medName);
            views.setTextViewText(R.id.widget_med_dosage, dosage);

            applyStatusBadgeStyle(views, status);

            Bitmap pillBitmap = PillBitmapRenderer.render(shape, color);
            views.setImageViewBitmap(R.id.widget_pill_image, pillBitmap);
        } else if (totalCount > 0) {
            views.setTextViewText(R.id.widget_status_badge, "Listo");
            views.setTextViewText(R.id.widget_time, "✓");
            views.setTextViewText(R.id.widget_med_name, "Todo listo");
            views.setTextViewText(R.id.widget_med_dosage, "Sin tomas hoy");
            applyStatusBadgeStyle(views, "done");

            Bitmap sunBitmap = PillBitmapRenderer.render("sun", "emerald");
            views.setImageViewBitmap(R.id.widget_pill_image, sunBitmap);
        } else {
            views.setTextViewText(R.id.widget_status_badge, "CalmaDosis");
            views.setTextViewText(R.id.widget_time, "");
            views.setTextViewText(R.id.widget_med_name, "Abre la app");
            views.setTextViewText(R.id.widget_med_dosage, "Ver tus tomas");
            applyStatusBadgeStyle(views, "upcoming");

            Bitmap defaultPill = PillBitmapRenderer.render("round", "teal");
            views.setImageViewBitmap(R.id.widget_pill_image, defaultPill);
        }

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent);

        appWidgetManager.updateAppWidget(appWidgetId, views);
    }

    private static String shortenStatus(String eyebrow, String status) {
        if ("due".equals(status)) return "Ahora";
        if ("overdue".equals(status)) return "Pendiente";
        if ("snoozed".equals(status)) return "Pospuesta";
        if (eyebrow != null && !eyebrow.isEmpty() && eyebrow.length() <= 12) return eyebrow;
        return "Próxima";
    }

    private static void applyStatusBadgeStyle(RemoteViews views, String status) {
        if ("due".equals(status)) {
            views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_teal);
            views.setTextColor(R.id.widget_status_badge, Color.parseColor("#115E59"));
        } else if ("overdue".equals(status) || "snoozed".equals(status)) {
            views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_amber);
            views.setTextColor(R.id.widget_status_badge, Color.parseColor("#92400E"));
        } else if ("done".equals(status)) {
            views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_emerald);
            views.setTextColor(R.id.widget_status_badge, Color.parseColor("#166534"));
        } else {
            views.setInt(R.id.widget_status_badge, "setBackgroundResource", R.drawable.widget_badge_slate);
            views.setTextColor(R.id.widget_status_badge, Color.parseColor("#334155"));
        }
    }
}

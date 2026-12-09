package com.calmadosis.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Local Capacitor plugin bridging React's focal dose state into the 2x2 Android Home Screen Widget.
 */
@CapacitorPlugin(name = "NextDoseWidget")
public class NextDoseWidgetPlugin extends Plugin {

    @PluginMethod
    public void updateWidget(PluginCall call) {
        Context context = getContext();
        SharedPreferences prefs = context.getSharedPreferences(
            NextDoseWidgetProvider.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        boolean hasDose = Boolean.TRUE.equals(call.getBoolean("hasDose", false));
        SharedPreferences.Editor editor = prefs.edit();
        editor.putBoolean(NextDoseWidgetProvider.KEY_HAS_DOSE, hasDose);
        editor.putInt(NextDoseWidgetProvider.KEY_TOTAL_COUNT, call.getInt("totalCount", 0));

        if (hasDose) {
            editor.putString(
                NextDoseWidgetProvider.KEY_MED_NAME,
                call.getString("medicationName", "CalmaDosis")
            );
            editor.putString(
                NextDoseWidgetProvider.KEY_DOSAGE,
                call.getString("dosageLabel", "1 pastilla")
            );
            editor.putString(NextDoseWidgetProvider.KEY_TIME, call.getString("time", "--:--"));
            editor.putString(NextDoseWidgetProvider.KEY_EYEBROW, call.getString("eyebrow", "Próxima"));
            editor.putString(NextDoseWidgetProvider.KEY_STATUS, call.getString("status", "upcoming"));
            editor.putString(NextDoseWidgetProvider.KEY_SHAPE, call.getString("shape", "round"));
            editor.putString(NextDoseWidgetProvider.KEY_COLOR, call.getString("color", "teal"));
        }
        editor.apply();

        NextDoseWidgetProvider.updateAllWidgets(context);
        call.resolve();
    }
}

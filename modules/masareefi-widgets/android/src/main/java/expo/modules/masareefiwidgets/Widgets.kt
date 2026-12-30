package expo.modules.masareefiwidgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PREFS = "masareefi_widgets"

private fun link(context: Context, path: String, requestCode: Int): PendingIntent {
  val intent = Intent(Intent.ACTION_VIEW, Uri.parse("masareefi://$path")).apply {
    setPackage(context.packageName)
    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  }
  return PendingIntent.getActivity(
    context,
    requestCode,
    intent,
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )
}

object WidgetRenderer {
  fun render(context: Context, manager: AppWidgetManager, id: Int, summary: Boolean) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val user = prefs.getString("userId", "") ?: ""
    val arabic = prefs.getString("locale", "ar") == "ar"
    val layout = if (summary) R.layout.masareefi_summary_widget else R.layout.masareefi_quick_add_widget
    val views = android.widget.RemoteViews(context.packageName, layout)
    views.setInt(
      R.id.masareefi_widget_root,
      "setLayoutDirection",
      if (arabic) View.LAYOUT_DIRECTION_RTL else View.LAYOUT_DIRECTION_LTR
    )
    val suffix = if (user.isNotEmpty()) "&userId=${Uri.encode(user)}" else ""
    views.setOnClickPendingIntent(
      R.id.masareefi_widget_root,
      link(context, "dashboard?source=widget$suffix", 100)
    )
    if (summary) {
      views.setTextViewText(
        R.id.masareefi_widget_title,
        if (arabic) "مصروفات هذا الشهر" else "Expenses this month"
      )
      val text = when {
        user.isEmpty() -> if (arabic) "سجّل الدخول إلى مصاريفي" else "Sign in to Masareefi"
        prefs.getBoolean("showAmounts", false) -> prefs.getString("summary", "") ?: ""
        else -> if (arabic) "افتح التطبيق لعرض المصروفات" else "Open the app to view expenses"
      }
      views.setTextViewText(R.id.masareefi_widget_summary, text)
    } else {
      views.setTextViewText(R.id.masareefi_widget_title, if (arabic) "مصاريفي" else "Masareefi")
      views.setTextViewText(R.id.masareefi_widget_expense, if (arabic) "+ مصروف" else "+ Expense")
      views.setTextViewText(R.id.masareefi_widget_income, if (arabic) "+ دخل" else "+ Income")
      views.setOnClickPendingIntent(
        R.id.masareefi_widget_expense,
        link(context, "add?type=EXPENSE$suffix", 101)
      )
      views.setOnClickPendingIntent(
        R.id.masareefi_widget_income,
        link(context, "add?type=INCOME$suffix", 102)
      )
    }
    manager.updateAppWidget(id, views)
  }

  fun updateAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    for (id in manager.getAppWidgetIds(ComponentName(context, QuickAddWidget::class.java))) {
      render(context, manager, id, false)
    }
    for (id in manager.getAppWidgetIds(ComponentName(context, ExpenseSummaryWidget::class.java))) {
      render(context, manager, id, true)
    }
  }
}

class QuickAddWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) WidgetRenderer.render(context, manager, id, false)
  }
}

class ExpenseSummaryWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) WidgetRenderer.render(context, manager, id, true)
  }
}

class MasareefiWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MasareefiWidgets")

    Function("update") { userId: String, locale: String, summary: String, showAmounts: Boolean ->
      val context = appContext.reactContext ?: return@Function null
      val editor = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear()
      editor.putString("userId", userId)
      editor.putString("locale", locale)
      editor.putBoolean("showAmounts", showAmounts)
      if (showAmounts) editor.putString("summary", summary)
      editor.commit()
      WidgetRenderer.updateAll(context)
      null
    }

    Function("clear") {
      val context = appContext.reactContext ?: return@Function null
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit()
      WidgetRenderer.updateAll(context)
      null
    }

    Function("setSecureScreen") { enabled: Boolean ->
      val activity = appContext.currentActivity
      activity?.runOnUiThread {
        if (enabled) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
      null
    }
  }
}

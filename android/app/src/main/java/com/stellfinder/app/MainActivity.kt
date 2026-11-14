package com.stellfinder.app

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private val calendarExecutor = Executors.newSingleThreadExecutor()
    private var calendarBridgeToken: String? = null
    private var pendingCalendarTest: Pair<CalendarTestAction, String>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        val toolbar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(4), dp(8), dp(4))
        }
        val title = TextView(this).apply {
            text = "Stellfinder"
            textSize = 18f
            setTextColor(Color.rgb(16, 43, 82))
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        val settingsPresentation = settingsButtonPresentation()
        val settingsButton = ImageButton(this).apply {
            setImageResource(R.drawable.ic_settings_gear)
            contentDescription = settingsPresentation.contentDescription
            background = null
            setPadding(dp(4), dp(4), dp(4), dp(4))
            setOnClickListener { showSettingsDialog() }
        }
        toolbar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        toolbar.addView(settingsButton, LinearLayout.LayoutParams(dp(40), dp(40)))
        root.setOnApplyWindowInsetsListener { _, insets ->
            toolbar.setPadding(dp(16), toolbarTopPadding(dp(4), insets.getInsets(WindowInsets.Type.statusBars()).top), dp(8), dp(4))
            insets
        }

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            addJavascriptInterface(CalendarTestBridge(), CALENDAR_BRIDGE_NAME)
            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    calendarBridgeToken = null
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (url == null || url != view.url || !isStellfinderPage(url)) return
                    val token = UUID.randomUUID().toString()
                    calendarBridgeToken = token
                    // Keep the capability in a top-frame closure, inaccessible to external iframes.
                    view.evaluateJavascript(
                        """
                        (() => {
                            const token = "$token";
                            window.StellfinderAndroid = {
                                calendarTestInsert: () => window.$CALENDAR_BRIDGE_NAME.calendarTestInsert(token),
                                calendarTestClear: () => window.$CALENDAR_BRIDGE_NAME.calendarTestClear(token)
                            };
                        })();
                        """.trimIndent(),
                        null,
                    )
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url.toString()
                    if (shouldOpenInExternalBrowser(currentLinkOpenMode(), url)) {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        return true
                    }
                    return false
                }
            }
            loadUrl(WEBSITE_URL)
        }

        root.addView(toolbar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(webView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        if (!LinkOpenMode.fromStoredValue(preferences.getString(LINK_MODE_KEY, null)).isPresent) {
            showLinkModeDialog(true)
        } else if (!NotificationSettings.isConfigured(preferences)) {
            showNotificationCategoryDialog(isFirstLaunch = true)
        }
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    private val preferences by lazy { getSharedPreferences(STELLFINDER_PREFERENCES_NAME, MODE_PRIVATE) }

    private fun currentLinkOpenMode(): LinkOpenMode =
        LinkOpenMode.fromStoredValue(preferences.getString(LINK_MODE_KEY, null)).orElse(LinkOpenMode.IN_APP)

    private fun showSettingsDialog() {
        AlertDialog.Builder(this)
            .setTitle("설정")
            .setItems(arrayOf("공식 링크 열기 방식", "일정 알림")) { _, which ->
                if (which == 0) showLinkModeDialog(false) else showNotificationCategoryDialog(false)
            }
            .show()
    }

    private fun showLinkModeDialog(isFirstLaunch: Boolean) {
        AlertDialog.Builder(this)
            .setTitle(if (isFirstLaunch) "공식 링크 열기 방식" else "링크 열기 방식 변경")
            .setMessage("공식 공지, 구매, 예매 링크를 여는 방식을 선택해 주세요. 설정에서 언제든 바꿀 수 있습니다.")
            .setPositiveButton("앱 안에서 열기") { _, _ ->
                saveLinkOpenMode(LinkOpenMode.IN_APP)
                if (isFirstLaunch) showNotificationCategoryDialog(true)
            }
            .setNegativeButton("기본 브라우저로 열기") { _, _ ->
                saveLinkOpenMode(LinkOpenMode.DEFAULT_BROWSER)
                if (isFirstLaunch) showNotificationCategoryDialog(true)
            }
            .setCancelable(!isFirstLaunch)
            .show()
    }

    private fun showNotificationCategoryDialog(isFirstLaunch: Boolean) {
        val selectedCategories = NotificationSettings.read(preferences).categories.toMutableSet()
        val categories = NotificationCategory.entries.toTypedArray()
        val dialog = AlertDialog.Builder(this)
            .setTitle(multiChoiceDialogTitle("알림을 받을 일정 종류를 선택하세요"))
            .setMultiChoiceItems(categories.map(NotificationCategory::label).toTypedArray(), BooleanArray(categories.size) { categories[it] in selectedCategories }) { _, which, checked ->
                if (checked) selectedCategories += categories[which] else selectedCategories -= categories[which]
            }
            .setPositiveButton("다음") { _, _ -> showNotificationLeadDayDialog(selectedCategories, isFirstLaunch) }
            .setNegativeButton(if (isFirstLaunch) "나중에" else "취소") { _, _ ->
                if (isFirstLaunch) NotificationSettings.save(preferences, NotificationSelection(emptySet(), emptySet()))
            }
            .setCancelable(!isFirstLaunch)
            .create()
        showRoundedDialog(dialog)
    }

    private fun showNotificationLeadDayDialog(categories: Set<NotificationCategory>, isFirstLaunch: Boolean) {
        val selectedDays = NotificationSettings.read(preferences).leadDays.toMutableSet()
        val leadTimes = NotificationLeadTime.entries.toTypedArray()
        val dialog = AlertDialog.Builder(this)
            .setTitle(multiChoiceDialogTitle("알림을 받을 때를 선택하세요"))
            .setMultiChoiceItems(leadTimes.map(NotificationLeadTime::label).toTypedArray(), BooleanArray(leadTimes.size) { leadTimes[it].days in selectedDays }) { _, which, checked ->
                if (checked) selectedDays += leadTimes[which].days else selectedDays -= leadTimes[which].days
            }
            .setPositiveButton("저장") { _, _ -> saveNotificationSelection(NotificationSelection(categories, selectedDays)) }
            .setNegativeButton("이전") { _, _ -> showNotificationCategoryDialog(isFirstLaunch) }
            .setCancelable(!isFirstLaunch)
            .create()
        showRoundedDialog(dialog)
    }

    private fun showRoundedDialog(dialog: AlertDialog) {
        dialog.show()
        dialog.window?.setBackgroundDrawable(GradientDrawable().apply {
            setColor(Color.WHITE)
            cornerRadius = dp(24).toFloat()
        })
    }

    private fun saveNotificationSelection(selection: NotificationSelection) {
        NotificationSettings.save(preferences, selection)
        if (selection.isEnabled) {
            scheduleEventNotifications(applicationContext)
            requestNotificationPermissionIfNeeded()
        } else {
            cancelEventNotifications(applicationContext)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
        }
    }

    private fun saveLinkOpenMode(mode: LinkOpenMode) {
        preferences.edit().putString(LINK_MODE_KEY, mode.name).apply()
    }

    private inner class CalendarTestBridge {
        @JavascriptInterface
        fun calendarTestInsert(token: String) {
            runOnUiThread { requestCalendarTest(CalendarTestAction.INSERT, token) }
        }

        @JavascriptInterface
        fun calendarTestClear(token: String) {
            runOnUiThread { requestCalendarTest(CalendarTestAction.CLEAR, token) }
        }
    }

    private fun isStellfinderPage(url: String?): Boolean {
        val uri = url?.let(Uri::parse) ?: return false
        return uri.scheme == "https" && uri.host == "stellfinder.vercel.app" && uri.port in listOf(-1, 443)
    }

    private fun hasCalendarPermissions(): Boolean = CALENDAR_PERMISSIONS.all {
        checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    private fun requestCalendarTest(action: CalendarTestAction, token: String) {
        if (isDestroyed || token != calendarBridgeToken || !isStellfinderPage(webView.url)) return
        if (!hasCalendarPermissions()) {
            if (pendingCalendarTest != null) return
            pendingCalendarTest = action to token
            requestPermissions(CALENDAR_PERMISSIONS, REQUEST_CALENDAR)
            return
        }
        calendarExecutor.execute {
            val message = try {
                val helper = CalendarHelper(applicationContext)
                when (action) {
                    CalendarTestAction.INSERT -> {
                        helper.insertTestEvents()
                        "STELLFINDER 캘린더에 테스트 일정 3개를 넣었습니다."
                    }
                    CalendarTestAction.CLEAR -> {
                        helper.clearTestCalendar()
                        "STELLFINDER 테스트 캘린더를 삭제했습니다."
                    }
                }
            } catch (error: Exception) {
                Log.e("CalendarTest", "Calendar test failed", error)
                "캘린더 테스트에 실패했습니다. 권한과 기기 로그를 확인해 주세요."
            }
            runOnUiThread {
                if (!isDestroyed) Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_CALENDAR) return
        val pending = pendingCalendarTest
        pendingCalendarTest = null
        if (hasCalendarPermissions()) {
            pending?.let { (action, token) -> requestCalendarTest(action, token) }
        } else {
            Toast.makeText(this, "캘린더 테스트에는 읽기 및 쓰기 권한이 필요합니다.", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        calendarBridgeToken = null
        calendarExecutor.shutdown()
        super.onDestroy()
    }

    private enum class CalendarTestAction { INSERT, CLEAR }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val WEBSITE_URL = "https://stellfinder.vercel.app"
        const val LINK_MODE_KEY = "link_open_mode"
        const val REQUEST_NOTIFICATIONS = 1
        const val REQUEST_CALENDAR = 2
        const val CALENDAR_BRIDGE_NAME = "__StellfinderCalendarTest"
        val CALENDAR_PERMISSIONS = arrayOf(android.Manifest.permission.READ_CALENDAR, android.Manifest.permission.WRITE_CALENDAR)
    }
}

fun toolbarTopPadding(basePadding: Int, statusBarInset: Int): Int = basePadding + statusBarInset

package com.poyara.crm

import android.Manifest
import android.annotation.SuppressLint
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.provider.ContactsContract
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import org.json.JSONObject
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.JavaScriptReplyProxy
import java.net.URLEncoder

/**
 * Single-icon Unified Shell for Poyara CRM.
 * - Frontend UI: Loads the responsive PWA so updates deploy instantly without APK rebuilds.
 * - Android bridge: explicitly selected system contact, dialer, shared text and media.
 * - No automatic address book mirroring or protected CRM cache.
 */
class PoyaraWebShellActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var lastRequestedUrl: String = ""
    private var showingOfflinePage = false
    private val offlinePageUrl = "https://poyara-preview.invalid/"

    private fun currentPwaUrl(): String = BuildConfig.POYARA_PWA_URL.trim()
    private fun isTrustedUrl(uri: Uri?): Boolean {
        val configured = Uri.parse(currentPwaUrl())
        return uri != null && configured.scheme == "https" && configured.host != null &&
            uri.scheme == "https" && uri.host.equals(configured.host, ignoreCase = true) &&
            (if (uri.port == -1) 443 else uri.port) == (if (configured.port == -1) 443 else configured.port)
    }

    private var pickReply: JavaScriptReplyProxy? = null
    private val contactPicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val reply = pickReply
        pickReply = null
        val payload = JSONObject().put("type", "pickCanceled")
        if (result.resultCode == android.app.Activity.RESULT_OK) {
            runCatching {
                val uri = result.data?.data ?: return@runCatching
                val nameColumn = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
                val phoneColumn = ContactsContract.CommonDataKinds.Phone.NUMBER
                contentResolver.query(uri, arrayOf(nameColumn, phoneColumn), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        payload.put("type", "pickedContact")
                        payload.put("name", cursor.getString(0) ?: "")
                        payload.put("phone", cursor.getString(1) ?: "")
                    }
                }
            }
        }
        runCatching { reply?.postMessage(payload.toString()) }
    }

    private fun installBridge(view: WebView) {
        val configured = Uri.parse(currentPwaUrl())
        if (!isTrustedUrl(configured) || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val origin = "https://" + configured.host + if (configured.port in 1..65535 && configured.port != 443) ":" + configured.port else ""
        WebViewCompat.addWebMessageListener(view, "PoyaraNative", setOf(origin)) { _, message, sourceOrigin, isMainFrame, reply ->
            if (isMainFrame && isTrustedUrl(sourceOrigin)) {
                runCatching {
                    val payload = JSONObject(message.data.orEmpty())
                    when (payload.optString("action")) {
                        "pickContact" -> if (pickReply == null) {
                            pickReply = reply
                            try {
                                contactPicker.launch(Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI))
                            } catch (e: Exception) {
                                pickReply = null
                                reply.postMessage(JSONObject().put("type", "pickCanceled").toString())
                            }
                        }
                        "dialNumber" -> {
                            val number = payload.optString("phone").trim()
                            if (number.matches(Regex("^[+]?\\d{5,16}$"))) startActivity(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)))
                        }
                    }
                }
            }
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.GetMultipleContents()
    ) { uris ->
        fileUploadCallback?.onReceiveValue(uris.toTypedArray())
        fileUploadCallback = null
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Permissions applied on next media/GPS request */ }

    private val roleLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { /* Role granted or skipped */ }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (isTrustedUrl(Uri.parse(currentPwaUrl()))) requestRuntimePermissions()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.setGeolocationEnabled(true)
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = false

            installBridge(this)

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return true
                    if (isTrustedUrl(uri)) return false
                    if (request.isForMainFrame && uri.scheme in setOf("https", "tel", "mailto", "sms", "smsto")) {
                        val action = if (uri.scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_VIEW
                        runCatching { startActivity(Intent(action, uri)) }
                    }
                    return true
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    if (showingOfflinePage && (url == offlinePageUrl || url == "about:blank" || url?.startsWith("data:text/html") == true)) return
                    if (isTrustedUrl(Uri.parse(url.orEmpty()))) showingOfflinePage = false
                    if (!url.isNullOrBlank() && !isTrustedUrl(Uri.parse(url)) && url != "about:blank") {
                        view?.stopLoading()
                        showOfflineFallback(view)
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame == true) {
                        showOfflineFallback(view)
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null || !isTrustedUrl(request.origin)) {
                        request?.deny()
                        return
                    }
                    val granted = request.resources.filter {
                        when (it) {
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> ContextCompat.checkSelfPermission(this@PoyaraWebShellActivity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> ContextCompat.checkSelfPermission(this@PoyaraWebShellActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                            else -> false
                        }
                    }
                    if (granted.isEmpty()) request.deny() else request.grant(granted.toTypedArray())
                }

                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?
                ) {
                    callback?.invoke(origin, origin != null && isTrustedUrl(Uri.parse(origin)) && (ContextCompat.checkSelfPermission(this@PoyaraWebShellActivity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || ContextCompat.checkSelfPermission(this@PoyaraWebShellActivity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED), false)
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = filePathCallback
                    val acceptTypes = fileChooserParams?.acceptTypes?.filter { it.isNotBlank() }.orEmpty()
                    val mime = if (acceptTypes.size == 1 && acceptTypes[0].contains("/")) acceptTypes[0] else "*/*"
                    fileChooserLauncher.launch(mime)
                    return true
                }
            }
        }

        setContentView(webView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        handleIncomingIntent(intent)
    }

    private fun showOfflineFallback(view: WebView?) {
        if (showingOfflinePage) return
        showingOfflinePage = true
        val html = """
            <!doctype html>
            <html lang="fa" dir="rtl">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width,initial-scale=1" />
              <style>
                body { font-family: sans-serif; background: #F4F7F8; color: #1C3038; margin: 0; padding: 24px; display: flex; min-height: 90vh; align-items: center; justify-content: center; }
                .card { background: #fff; border-radius: 18px; padding: 24px; max-width: 360px; width: 100%; box-shadow: 0 8px 24px rgba(0,0,0,.06); text-align: center; }
                h2 { margin: 0 0 8px; font-size: 18px; color: #08685F; }
                p { margin: 0 0 18px; font-size: 13px; color: #4F6573; line-height: 1.7; }
                button { width: 100%; border: 0; border-radius: 12px; padding: 12px; font-size: 14px; font-weight: 700; cursor: pointer; margin-top: 8px; }
                .primary { background: #08685F; color: #fff; }
                .secondary { background: #D8F3E9; color: #08685F; }
              </style>
            </head>
            <body>
              <div class="card">
                <h2>پویارا CRM</h2>
                <p>آدرس امن رابط وب هنوز تنظیم نشده یا سرور در دسترس نیست. داده‌های بومی این نسخه آزمایشی جدا هستند.</p>
                <p>پس از اتصال، برنامه را دوباره باز کنید.</p>
              </div>
            </body>
            </html>
        """.trimIndent()
        view?.loadDataWithBaseURL(offlinePageUrl, html, "text/html", "UTF-8", null)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        val base = currentPwaUrl().trimEnd('/')
        if (!isTrustedUrl(Uri.parse(base))) {
            showOfflineFallback(webView)
            return
        }
        val action = intent?.action
        val sharedText = if (action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true) {
            listOfNotNull(
                intent.getStringExtra(Intent.EXTRA_SUBJECT)?.takeIf { it.isNotBlank() },
                intent.getStringExtra(Intent.EXTRA_TEXT)?.takeIf { it.isNotBlank() }
            ).joinToString("\n").trim()
        } else {
            ""
        }

        val callerPhone = intent?.getStringExtra("poyara_caller_phone").orEmpty()
        val quickCapture = intent?.getBooleanExtra("quick_capture", false) == true

        val targetUrl = when {
            sharedText.isNotBlank() -> "$base/#share=1&text=${URLEncoder.encode(sharedText, "UTF-8")}"
            callerPhone.isNotBlank() -> "$base/#call_phone=${URLEncoder.encode(callerPhone, "UTF-8")}"
            quickCapture -> "$base/#share=1"
            else -> base
        }
        lastRequestedUrl = targetUrl
        showingOfflinePage = false
        webView.loadUrl(targetUrl)
    }

    private fun requestRuntimePermissions() {
        val needed = buildList {
            add(Manifest.permission.RECORD_AUDIO)
            add(Manifest.permission.CAMERA)
            add(Manifest.permission.ACCESS_FINE_LOCATION)
            add(Manifest.permission.READ_PHONE_STATE)
            if (Build.VERSION.SDK_INT >= 33) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            permissionLauncher.launch(needed.toTypedArray())
        }
    }

}

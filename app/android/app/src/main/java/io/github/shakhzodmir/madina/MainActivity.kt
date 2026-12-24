package io.github.shakhzodmir.madina

import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.graphics.toColorInt
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors

/** Экран: внутри та же страница плеера, а файлы, музыку и виджет даёт ей телефон. */
class MainActivity : ComponentActivity() {
    lateinit var web: WebView; private set
    private var page: JavaScriptReplyProxy? = null
    private var inset = ""
    private val files = Executors.newSingleThreadExecutor()
    private val importer = Importer(this) { token, percent -> event("copy", JSONObject().put("token", token).put("percent", percent)) }
    private val tellState: (JSONObject) -> Unit = { event("state", it) }
    private var chosen: ((List<Uri>) -> Unit)? = null
    private val chooser = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { chosen?.invoke(it); chosen = null }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(saved)
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        web = WebView(this)
        val frame = FrameLayout(this).apply { addView(web, ViewGroup.LayoutParams(-1, -1)) }
        setContentView(frame)
        Engine.player // поднимает прошлый список и цвета
        paint(Engine.look.back, Engine.look.dark)
        web.setBackgroundColor(0)
        web.settings.apply { javaScriptEnabled = true; domStorageEnabled = true; mediaPlaybackRequiresUserGesture = false; textZoom = 100 }
        web.webViewClient = Pages()
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Toast.makeText(this, "Обнови «Android System WebView» в Google Play и открой плеер снова", Toast.LENGTH_LONG).show()
            return
        }
        WebViewCompat.addWebMessageListener(web, "madinaAndroid", setOf(HOME)) { _, message, _, _, reply ->
            page = reply
            val m = JSONObject(message.data!!)
            answer(m.getInt("id"), m.getString("name"), m.getJSONObject("args"), reply)
        }
        Engine.onState = tellState
        Engine.onFail = { event("failed", JSONObject()) }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { _, all ->
            val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keys = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
            frame.setPadding(0, 0, 0, keys)
            val d = resources.displayMetrics.density
            val next = "--inset-top:${bars.top / d}px;--inset-right:${bars.right / d}px;--inset-left:${bars.left / d}px;--inset-bottom:${if (keys > 0) 0f else bars.bottom / d}px"
            val first = inset.isEmpty()
            if (next != inset) {
                inset = next
                if (first) web.loadUrl(HOME + "/index.html" + place(intent))
                else web.evaluateJavascript(next.split(";").joinToString("") { "document.documentElement.style.setProperty('${it.substringBefore(":")}','${it.substringAfter(":")}');" }, null)
            }
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = web.evaluateJavascript("!!window.madinaBack&&window.madinaBack()") { if (it != "true") moveTaskToBack(true) }
        })
    }

    private fun place(intent: Intent?) = intent?.getStringExtra("place")?.let { "#$it" } ?: ""
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val place = place(intent)
        if (place.isNotEmpty()) web.evaluateJavascript("location.hash=${JSONObject.quote(place)}", null)
    }
    override fun onStart() { super.onStart(); web.onResume() }
    override fun onStop() { super.onStop(); web.onPause() }
    override fun onDestroy() {
        if (Engine.onState === tellState) { Engine.onState = null; Engine.onFail = null }
        importer.cancelAll()
        super.onDestroy()
        web.destroy()
    }

    private fun paint(back: String, dark: Boolean) {
        window.decorView.setBackgroundColor(back.toColorInt())
        WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !dark }
    }

    /* ---------- разговор со страницей ---------- */

    private fun event(name: String, data: JSONObject) = runOnUiThread { page?.postMessage(JSONObject().put("event", name).put("data", data).toString()) }

    private fun answer(id: Int, name: String, a: JSONObject, reply: JavaScriptReplyProxy) {
        fun send(result: Result<Any?>) = runOnUiThread {
            val m = JSONObject().put("id", id)
            result.onSuccess { m.put("data", if (it is Unit) JSONObject.NULL else it) }.onFailure { m.put("error", it.message ?: "Ошибка") }
            if (!isDestroyed) reply.postMessage(m.toString())
        }
        fun disk(work: () -> Any?) = files.execute { send(runCatching(work)) }
        when (name) {
            "read" -> disk { Files.read(a.getString("name")) }
            "write" -> disk { Files.write(a.getString("name"), a.getString("text")) }
            "slice" -> disk {
                RandomAccessFile(Files.inside("media", a.getString("file")), "r").use { f ->
                    val start = a.getLong("start").coerceIn(0, f.length())
                    val bytes = ByteArray(minOf(a.getLong("length"), f.length() - start, 9L shl 20).toInt())
                    f.seek(start); f.readFully(bytes)
                    Base64.encodeToString(bytes, Base64.NO_WRAP)
                }
            }
            "drop" -> disk { Files.inside("media", a.getString("file")).delete(); Unit }
            "putCover" -> disk {
                val file = java.util.UUID.randomUUID().toString() + ".jpg"
                Files.inside("covers", file).writeBytes(Base64.decode(a.getString("data"), Base64.DEFAULT)); file
            }
            "dropCover" -> disk { Files.inside("covers", a.getString("file")).delete(); Unit }
            "strays" -> send(Result.success(JSONArray()))
            "pick" -> { chosen?.invoke(listOf()); chosen = { uris -> disk { JSONArray(uris.map(::describe)) } }
                runCatching { chooser.launch(arrayOf("audio/*", "video/*", "application/ogg")) }.onFailure { chosen = null; send(Result.failure(it)) } }
            "take" -> importer.take(a.getString("token")) { send(it) }
            "cancel" -> { importer.cancel(a.getString("token")); send(Result.success(null)) }
            else -> send(runCatching { command(name, a) })
        }
    }

    private fun command(name: String, a: JSONObject): Any? {
        when (name) {
            "state" -> return Engine.state()
            "play" -> Engine.play()
            "pause" -> Engine.pause()
            "next" -> Engine.step(1)
            "previous" -> Engine.step(-1)
            "seek" -> Engine.seek(a.getDouble("position"))
            "sleep" -> Engine.sleep(a.getLong("until"))
            "open" -> Engine.open(Track(a.getJSONObject("item")), a.getBoolean("play"), a.getDouble("position"))
            "queue" -> { val list = a.getJSONArray("items")
                Engine.setQueue((0 until list.length()).map { Track(list.getJSONObject(it)) }, a.getInt("loop"), a.getBoolean("shuffle")) }
            "name" -> Engine.setLook(Engine.look.copy(name = a.getString("name")))
            "bars" -> { paint(a.getString("color"), a.getBoolean("dark"))
                Engine.setLook(Engine.look.copy(dark = a.getBoolean("dark"), back = a.getString("color"), accent = a.getString("accent"))) }
            "pinWidget" -> {
                val manager = getSystemService(AppWidgetManager::class.java)
                if (!manager.isRequestPinAppWidgetSupported || !manager.requestPinAppWidget(ComponentName(this, Widget::class.java), null, null))
                    Toast.makeText(this, "Зажми пустое место на главном экране → Виджеты → Madina", Toast.LENGTH_LONG).show()
            }
            else -> error("Неизвестная команда")
        }
        return null
    }

    private fun describe(uri: Uri): JSONObject {
        var name = uri.lastPathSegment ?: "Запись"; var size = 0L
        runCatching { contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
            if (it.moveToFirst()) { it.getString(0)?.let { n -> name = n }; size = it.getLong(1) }
        } }
        return JSONObject().put("token", uri.toString()).put("name", name).put("size", size).put("type", contentResolver.getType(uri) ?: "")
    }

    /* ---------- страница и файлы для неё ---------- */

    private inner class Pages : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.url.host != HOME.toUri().host) return null
            return runCatching { serve(request) }.getOrElse { WebResourceResponse("text/plain", null, 404, "Not Found", mapOf(), "".byteInputStream()) }
        }
        private fun serve(request: WebResourceRequest): WebResourceResponse {
            val path = request.url.path!!.trimStart('/')
            val folder = path.substringBefore('/'); val name = path.substringAfter('/')
            if (folder != "media" && folder != "covers") {
                val stream = assets.open(path)
                if (path != "index.html") return WebResourceResponse(kind(path), null, stream)
                val html = stream.use { it.readBytes().decodeToString() }.replaceFirst("<html ", "<html style=\"$inset\" ")
                return WebResourceResponse("text/html", "utf-8", html.byteInputStream())
            }
            val file = Files.inside(folder, name); val size = file.length()
            val type = if (folder == "covers") "image/jpeg" else kind(name)
            val range = Regex("bytes=(\\d+)-(\\d*)").find(request.requestHeaders.entries.firstOrNull { it.key.equals("range", true) }?.value ?: "")
            val stream = file.inputStream()
            if (range == null) return WebResourceResponse(type, null, 200, "OK", mapOf("Accept-Ranges" to "bytes"), stream)
            // До нужного места в файле WebView доматывает сам
            val from = range.groupValues[1].toLong(); val to = range.groupValues[2].toLongOrNull()?.coerceAtMost(size - 1) ?: (size - 1)
            return WebResourceResponse(type, null, 206, "Partial Content", mapOf("Accept-Ranges" to "bytes", "Content-Range" to "bytes $from-$to/$size"), stream)
        }
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.host == HOME.toUri().host) return false
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
            return true
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { recreate(); return true }
    }

    companion object {
        const val HOME = "https://appassets.androidplatform.net"
        fun kind(name: String) = when (name.substringAfterLast('.').lowercase()) {
            "js" -> "text/javascript"; "css" -> "text/css"; "html" -> "text/html"; "svg" -> "image/svg+xml"; "webp" -> "image/webp"; "png" -> "image/png"
            "woff" -> "font/woff"; "mp3" -> "audio/mpeg"; "m4a", "aac" -> "audio/mp4"; "wav" -> "audio/wav"; "flac" -> "audio/flac"; "ogg", "opus" -> "audio/ogg"
            "webm" -> "video/webm"; "mkv" -> "video/x-matroska"; "mp4", "m4v", "mov", "3gp" -> "video/mp4"; else -> "application/octet-stream"
        }
    }
}

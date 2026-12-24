package io.github.shakhzodmir.madina

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.net.toUri
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** Копирует выбранный файл в папку приложения и узнаёт, что в нём. */
class Importer(private val context: Context, private val progress: (String, Int) -> Unit) {
    private val worker = Executors.newSingleThreadExecutor()
    private val stopped = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var closed = false

    fun cancel(token: String) { stopped.add(token) }
    fun cancelAll() { closed = true; worker.shutdown() }
    fun take(token: String, done: (Result<JSONObject>) -> Unit) { stopped.remove(token); worker.execute { done(runCatching { copy(token) }) } }

    private fun copy(token: String): JSONObject {
        val uri = token.toUri(); val resolver = context.contentResolver
        var name = ""; var size = 0L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
            if (it.moveToFirst()) { name = it.getString(0) ?: ""; size = it.getLong(1) }
        }
        val folder = Files.dir("media")
        if (size + (50L shl 20) > folder.usableSpace) error("На телефоне не хватает места")
        val end = name.substringAfterLast('.', "").lowercase().takeIf { Regex("[a-z0-9]{2,5}").matches(it) }
            ?: MimeTypeMap.getSingleton().getExtensionFromMimeType(resolver.getType(uri)) ?: "bin"
        val file = File(folder, UUID.randomUUID().toString() + "." + end)
        try {
            var written = 0L; var shown = -1
            (resolver.openInputStream(uri) ?: error("Не удалось прочитать файл")).use { from -> file.outputStream().use { to ->
                val part = ByteArray(1 shl 18)
                while (true) {
                    if (closed || token in stopped) error("Загрузка отменена")
                    val n = from.read(part); if (n < 0) break
                    to.write(part, 0, n); written += n
                    val percent = if (size > 0) (written * 100 / size).toInt().coerceAtMost(100) else 0
                    if (percent != shown) { shown = percent; progress(token, percent) }
                }
            } }
            return about(file).put("file", file.name).put("size", written)
        } catch (e: Throwable) { file.delete(); throw e }
    }

    private fun about(file: File): JSONObject {
        val media = MediaMetadataRetriever()
        try {
            val known = runCatching { media.setDataSource(file.path) }.isSuccess
            val video = known && media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes"
            val audio = known && media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) == "yes"
            if (!video && !audio) error("Телефон не может открыть этот файл")
            val duration = (media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0) / 1000.0
            var thumb = ""
            if (video) runCatching {
                val frame = media.getFrameAtTime((minOf(duration / 4, 3.0) * 1_000_000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC)!!
                val scale = minOf(1f, 720f / maxOf(frame.width, frame.height))
                val small = Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt().coerceAtLeast(1), (frame.height * scale).toInt().coerceAtLeast(1), true)
                thumb = ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray().let { Base64.encodeToString(it, Base64.NO_WRAP) }
            }
            return JSONObject().put("duration", duration).put("video", video).put("thumb", thumb)
        } finally { runCatching { media.release() } }
    }
}

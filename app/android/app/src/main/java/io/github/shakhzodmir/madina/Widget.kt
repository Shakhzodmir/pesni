package io.github.shakhzodmir.madina

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.createBitmap
import androidx.core.graphics.toColorInt
import java.io.InputStream

/** Кнопки виджета: работают и тогда, когда плеер закрыт. */
class WidgetTap : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            "toggle" -> Engine.toggle()
            "next" -> Engine.step(1)
            "previous" -> Engine.step(-1)
        }
    }
}

class Widget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context, true)
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        if (Build.VERSION.SDK_INT < 31) refresh(context, true)
    }

    companion object {
        private var shown: Any? = null
        private var cover: Pair<String, Bitmap?>? = null

        fun refresh(context: Context, force: Boolean = false) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, Widget::class.java))
            if (ids.isEmpty()) { shown = null; return }
            val meta = Engine.player.currentMediaItem?.mediaMetadata
            val next = listOf(meta?.title, meta?.artist, meta?.artworkUri, Engine.playing, Engine.look)
            if (!force && next == shown) return
            shown = next
            if (Build.VERSION.SDK_INT >= 31) manager.updateAppWidget(ids, RemoteViews(mapOf(
                SizeF(100f, 40f) to view(context, R.layout.widget_row, false),
                SizeF(110f, 110f) to view(context, R.layout.widget_small),
                SizeF(300f, 40f) to view(context, R.layout.widget_row),
                SizeF(270f, 110f) to view(context, R.layout.widget_mid),
                SizeF(340f, 120f) to view(context, R.layout.widget_big),
                SizeF(180f, 260f) to view(context, R.layout.widget_tall))))
            else for (id in ids) {
                val o = manager.getAppWidgetOptions(id)
                val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 260); val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 120)
                manager.updateAppWidget(id, when {
                    h < 110 -> view(context, R.layout.widget_row, w >= 300)
                    h >= 260 && w >= 180 -> view(context, R.layout.widget_tall)
                    w < 270 -> view(context, R.layout.widget_small)
                    w < 340 -> view(context, R.layout.widget_mid)
                    else -> view(context, R.layout.widget_big)
                })
            }
        }

        private fun view(context: Context, layout: Int, roomy: Boolean = true) = RemoteViews(context.packageName, layout).apply {
            val look = Engine.look; val meta = Engine.player.currentMediaItem?.mediaMetadata
            val accent = look.accent.toColorInt()
            val onPhoto = layout == R.layout.widget_small
            val ink = if (look.dark || onPhoto) -1 else 0xFF2B1A22.toInt()
            setInt(R.id.back, "setColorFilter", look.back.toColorInt())
            setTextViewText(R.id.title, meta?.title ?: "Любимые песни"); setTextColor(R.id.title, ink)
            setTextViewText(R.id.artist, meta?.artist ?: "Открой плеер"); setTextColor(R.id.artist, ColorUtils.setAlphaComponent(ink, 178))
            if (!onPhoto && layout != R.layout.widget_row) {
                setTextViewText(R.id.name, look.name + " ❤️"); setTextColor(R.id.name, ColorUtils.setAlphaComponent(ink, 178))
            }
            picture(context)?.let { setImageViewBitmap(R.id.cover, it) }
            setImageViewResource(R.id.play, if (Engine.playing) R.drawable.pause else R.drawable.play)
            setContentDescription(R.id.play, if (Engine.playing) "Пауза" else "Играть")
            setInt(R.id.disc, "setColorFilter", accent)
            setInt(R.id.play, "setColorFilter", if (ColorUtils.calculateContrast(-1, accent) > 2.6) -1 else 0xFF1B1218.toInt())
            val open = PendingIntent.getActivity(context, 1, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            setOnClickPendingIntent(R.id.root, open)
            // Пока плеер ни разу не открывали, играть нечего: кнопки открывают его
            setOnClickPendingIntent(R.id.play, if (meta == null) open else tap(context, "toggle"))
            if (!onPhoto) {
                setOnClickPendingIntent(R.id.next, if (meta == null) open else tap(context, "next"))
                setOnClickPendingIntent(R.id.previous, if (meta == null) open else tap(context, "previous"))
                setInt(R.id.next, "setColorFilter", ink); setInt(R.id.previous, "setColorFilter", ink)
                if (!roomy) setViewVisibility(R.id.previous, View.GONE)
            }
        }

        private fun tap(context: Context, action: String) = PendingIntent.getBroadcast(context, 0,
            Intent(context, WidgetTap::class.java).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), PendingIntent.FLAG_IMMUTABLE)

        /** Квадратная обложка со скруглёнными углами; последняя остаётся в памяти. */
        private fun picture(context: Context): Bitmap? {
            val uri = Engine.player.currentMediaItem?.mediaMetadata?.artworkUri ?: return null
            cover?.let { if (it.first == uri.toString()) return it.second }
            fun stream(): InputStream = if (uri.scheme == "asset") context.assets.open(uri.path!!.drop(1)) else context.contentResolver.openInputStream(uri)!!
            val picture = runCatching {
                val size = 420
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                stream().use { BitmapFactory.decodeStream(it, null, bounds) }
                val options = BitmapFactory.Options().apply { inSampleSize = Integer.highestOneBit((minOf(bounds.outWidth, bounds.outHeight) / size).coerceAtLeast(1)) }
                val source = stream().use { BitmapFactory.decodeStream(it, null, options) }!!
                createBitmap(size, size).also { result ->
                    val scale = size / minOf(source.width, source.height).toFloat()
                    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
                    paint.shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                        setLocalMatrix(Matrix().apply { setScale(scale, scale); postTranslate((size - source.width * scale) / 2, (size - source.height * scale) / 2) })
                    }
                    Canvas(result).drawRoundRect(0f, 0f, size.toFloat(), size.toFloat(), 52f, 52f, paint)
                }
            }.getOrNull()
            cover = uri.toString() to picture
            return picture
        }
    }
}

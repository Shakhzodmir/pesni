package io.github.shakhzodmir.madina

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.AtomicFile
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        Files.base = filesDir
        Engine.app = this
    }
}

/** Папки приложения: сами записи, обложки и описания. */
object Files {
    lateinit var base: File
    fun dir(name: String) = File(base, name).apply { mkdirs() }
    /** Имя приходит со страницы, поэтому наружу из папки оно вести не должно. */
    fun inside(dir: String, name: String): File {
        require(name.isNotEmpty() && name == File(name).name && name != "..") { "Неверное имя файла" }
        return File(dir(dir), name)
    }
    fun read(name: String): String =
        try { String(AtomicFile(inside("data", "$name.json")).readFully()) } catch (_: java.io.FileNotFoundException) { "" }
    fun write(name: String, text: String) {
        val file = AtomicFile(inside("data", "$name.json"))
        val out = file.startWrite()
        try { out.write(text.toByteArray()); file.finishWrite(out) } catch (e: Exception) { file.failWrite(out); throw e }
    }
    /** Адрес со страницы → файл в папке приложения или внутри самой программы. */
    fun uri(path: String): Uri = when {
        path.startsWith("/media/") -> inside("media", Uri.decode(path.removePrefix("/media/"))).toUri()
        path.startsWith("/covers/") -> inside("covers", Uri.decode(path.removePrefix("/covers/"))).toUri()
        else -> "asset:///${path.removePrefix("./")}".toUri()
    }
}

data class Track(val id: String, val title: String, val artist: String, val src: String, val cover: String, val duration: Double) {
    constructor(o: JSONObject) : this(o.getString("id"), o.getString("title"), o.optString("artist"), o.getString("src"), o.optString("cover"), o.optDouble("duration", 0.0))
    fun json() = JSONObject().put("id", id).put("title", title).put("artist", artist).put("src", src).put("cover", cover).put("duration", duration)
}

data class Look(val name: String = "Madina", val dark: Boolean = false, val back: String = "#ffd9d0", val accent: String = "#ec476b")

/** Проигрыватель. Живёт отдельно от экрана: им управляют и плеер, и виджет, и экран блокировки. */
object Engine {
    lateinit var app: Context
    private val main = Handler(Looper.getMainLooper())
    private val disk = Executors.newSingleThreadExecutor()
    private var queue = listOf<Track>()
    private var loop = 0
    private var shuffle = false
    private var sleep = 0L
    var look = Look(); private set
    var onState: ((JSONObject) -> Unit)? = null
    var onFail: (() -> Unit)? = null

    val player: ExoPlayer by lazy {
        ExoPlayer.Builder(app)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build().also {
                // Картинку видео показывает страница, здесь нужен только звук
                it.trackSelectionParameters = it.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true).build()
                restore(it)
                it.addListener(watcher)
            }
    }

    private val watcher = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            if (events.containsAny(Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_PLAYBACK_STATE_CHANGED,
                    Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_MEDIA_METADATA_CHANGED)) changed()
        }
        override fun onPlayWhenReadyChanged(play: Boolean, reason: Int) {
            if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) finished()
        }
        override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) finished() }
        override fun onMediaItemTransition(item: MediaItem?, reason: Int) { main.post { dropGuests() } }
        override fun onPlayerError(error: PlaybackException) { player.pause(); onFail?.invoke() }
    }

    /** Список кончился или сработал таймер «до конца записи»: возвращаемся к началу песни. */
    private fun finished() {
        val id = player.currentMediaItem?.mediaId
        sleep(0)
        main.post {
            val p = player
            p.pause()
            p.seekTo((0 until p.mediaItemCount).firstOrNull { p.getMediaItemAt(it).mediaId == id } ?: p.currentMediaItemIndex, 0)
        }
    }

    /* ---------- команды ---------- */

    fun setQueue(tracks: List<Track>, loop: Int, shuffle: Boolean) {
        val same = tracks == queue
        queue = tracks; this.loop = loop; this.shuffle = shuffle
        if (!same) fill()
        modes(player); changed()
    }

    private fun modes(p: ExoPlayer) {
        p.shuffleModeEnabled = shuffle
        p.repeatMode = when {
            loop == 2 -> Player.REPEAT_MODE_ONE
            loop == 1 || shuffle && queue.size > 1 -> Player.REPEAT_MODE_ALL
            else -> Player.REPEAT_MODE_OFF
        }
    }

    /** Меняет список вокруг текущей песни, не прерывая её. */
    private fun fill() {
        val p = player; val now = p.currentMediaItem?.mediaId
        if (now == null) { p.setMediaItems(queue.map(::item)); return }
        val at = queue.indexOfFirst { it.id == now }
        p.removeMediaItems(p.currentMediaItemIndex + 1, p.mediaItemCount)
        p.removeMediaItems(0, p.currentMediaItemIndex)
        if (at >= 0) {
            val fresh = item(queue[at])
            if (fresh != p.getMediaItemAt(0)) p.replaceMediaItem(0, fresh)
            p.addMediaItems(1, queue.drop(at + 1).map(::item))
            p.addMediaItems(0, queue.take(at).map(::item))
        } else p.addMediaItems(1, queue.map(::item))
    }

    /** Песня не из текущей подборки уходит из списка, как только доиграла. */
    private fun dropGuests() {
        val ids = queue.mapTo(HashSet()) { it.id }; val p = player
        for (i in p.mediaItemCount - 1 downTo 0) if (i != p.currentMediaItemIndex && p.getMediaItemAt(i).mediaId !in ids) p.removeMediaItem(i)
    }

    fun open(track: Track, play: Boolean, seconds: Double) {
        val p = player
        var at = (0 until p.mediaItemCount).firstOrNull { p.getMediaItemAt(it).mediaId == track.id }
        if (at == null) {
            at = if (p.mediaItemCount == 0) 0 else p.currentMediaItemIndex + 1
            p.addMediaItem(at, item(track))
        }
        if (!play) p.pause()
        p.seekTo(at, (seconds * 1000).toLong())
        if (play) play() else { p.prepare(); changed() }
    }

    fun play() {
        val p = player
        if (p.mediaItemCount == 0) return
        if (PlayerService.live == null) try {
            ContextCompat.startForegroundService(app, Intent(app, PlayerService::class.java).putExtra(PlayerService.START, true))
        } catch (_: IllegalStateException) {}
        if (p.playbackState == Player.STATE_IDLE) p.prepare()
        p.play()
    }
    fun pause() = player.pause()
    val playing get() = player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE
    fun toggle() = if (playing) pause() else play()

    fun step(dir: Int) {
        val p = player; val line = p.currentTimeline
        if (line.isEmpty) return
        if (dir > 0) { if (p.hasNextMediaItem()) p.seekToNextMediaItem() else p.seekToDefaultPosition(line.getFirstWindowIndex(p.shuffleModeEnabled)) }
        else { if (p.hasPreviousMediaItem()) p.seekToPreviousMediaItem() else p.seekToDefaultPosition(line.getLastWindowIndex(p.shuffleModeEnabled)) }
        play()
    }

    fun seek(seconds: Double) = player.seekTo((seconds * 1000).toLong().coerceAtLeast(0))

    private val nap = Runnable { sleep = 0; player.pause(); changed() }
    /** 0 — выключить, -1 — до конца записи, иначе время остановки. */
    fun sleep(until: Long) {
        sleep = until
        main.removeCallbacks(nap)
        player.pauseAtEndOfMediaItems = until == -1L
        if (until > 0) main.postDelayed(nap, (until - System.currentTimeMillis()).coerceAtLeast(0))
        changed()
    }

    fun setLook(next: Look) {
        if (next == look) return
        look = next; save(); Widget.refresh(app)
    }

    /* ---------- состояние ---------- */

    private fun item(t: Track) = MediaItem.Builder().setMediaId(t.id).setUri(Files.uri(t.src)).setMediaMetadata(
        MediaMetadata.Builder().setTitle(t.title).setArtist(t.artist).setArtworkUri(Files.uri(t.cover)).setIsPlayable(true).setIsBrowsable(false).build()).build()

    fun state(): JSONObject {
        val p = player
        return JSONObject().put("id", p.currentMediaItem?.mediaId ?: "").put("playing", playing)
            .put("position", p.currentPosition / 1000.0).put("duration", if (p.duration > 0) p.duration / 1000.0 else 0.0).put("sleep", sleep)
    }

    private fun changed() {
        onState?.invoke(state())
        Widget.refresh(app); save()
        main.removeCallbacks(tick)
        if (playing) main.postDelayed(tick, 5000)
    }
    private val tick = object : Runnable { override fun run() { save(); if (playing) main.postDelayed(this, 5000) } }

    private fun save() {
        val p = player; val list = queue; val l = look
        val head = JSONObject().put("id", p.currentMediaItem?.mediaId ?: "").put("at", p.currentPosition).put("loop", loop).put("shuffle", shuffle)
            .put("name", l.name).put("dark", l.dark).put("back", l.back).put("accent", l.accent)
        disk.execute { runCatching { Files.write("player", head.put("queue", JSONArray(list.map { it.json() })).toString()) } }
    }

    private fun restore(p: ExoPlayer) {
        val o = runCatching { JSONObject(Files.read("player")) }.getOrNull() ?: return
        runCatching {
            look = Look(o.getString("name"), o.getBoolean("dark"), o.getString("back"), o.getString("accent"))
            val list = o.getJSONArray("queue")
            queue = (0 until list.length()).map { Track(list.getJSONObject(it)) }
            loop = o.getInt("loop"); shuffle = o.getBoolean("shuffle")
            p.setMediaItems(queue.map(::item), queue.indexOfFirst { it.id == o.getString("id") }.coerceAtLeast(0), o.getLong("at"))
            modes(p)
        }
    }
}

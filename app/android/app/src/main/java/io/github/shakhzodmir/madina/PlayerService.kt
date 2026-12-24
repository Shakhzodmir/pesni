package io.github.shakhzodmir.madina

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/** Держит музыку живой, когда плеер закрыт, и показывает её в шторке и на экране блокировки. */
@OptIn(UnstableApi::class)
class PlayerService : MediaSessionService() {
    private lateinit var session: MediaSession

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "Музыка", NotificationManager.IMPORTANCE_LOW))
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).setChannelId(CHANNEL).setNotificationId(ID).build()
            .apply { setSmallIcon(R.drawable.note) })
        session = MediaSession.Builder(this, Engine.player).setSessionActivity(
            PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)).build()
        addSession(session)
        live = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Система ждёт уведомление сразу; через миг его сменит настоящее, с обложкой и кнопками
        if (intent?.getBooleanExtra(START, false) == true) {
            val now = Engine.player.mediaMetadata
            ServiceCompat.startForeground(this, ID, NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.note)
                .setContentTitle(now.title ?: "Madina").setContentText(now.artist).setSilent(true).build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        }
        super.onStartCommand(intent, flags, startId)
        return START_NOT_STICKY
    }

    override fun onGetSession(controller: MediaSession.ControllerInfo) = session

    override fun onDestroy() {
        live = null
        Engine.pause()
        session.release()
        super.onDestroy()
    }

    companion object {
        const val START = "start"
        private const val CHANNEL = "music"
        private const val ID = 1
        var live: PlayerService? = null; private set
    }
}

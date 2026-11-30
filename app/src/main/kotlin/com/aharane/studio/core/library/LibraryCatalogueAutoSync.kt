package com.aharane.studio.core.library

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.SystemClock
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.aharane.studio.core.network.AharaneRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex

/** Nonblocking startup/foreground catalogue invalidation with bounded polling and failed-refresh backoff. */
@Composable
fun LibraryCatalogueAutoSync(repository: AharaneRepository, enabled: Boolean) {
    val application = LocalContext.current.applicationContext as? Application
    val scope = rememberCoroutineScope()
    val server = repository.serverCacheKey
    val mutex = remember(server) { Mutex() }
    var lastAttempt by remember(server) { mutableLongStateOf(0L) }
    var retryDelay by remember(server) { mutableLongStateOf(60_000L) }
    suspend fun sync() {
        if (!enabled || server.isBlank() || (lastAttempt != 0L && SystemClock.elapsedRealtime() - lastAttempt < retryDelay) || !mutex.tryLock()) return
        try {
            lastAttempt = SystemClock.elapsedRealtime()
            var failed = false
            for (account in listOf("private", "public")) {
                try { repository.syncLibrary(account) }
                catch (cancelled: CancellationException) { throw cancelled }
                catch (_: Exception) { failed = true }
            }
            retryDelay = if (failed) (retryDelay * 2).coerceAtMost(15 * 60_000L) else 60_000L
        } finally { mutex.unlock() }
    }
    LaunchedEffect(enabled, server) {
        if (enabled) {
            sync()
            while (true) {
                delay(15 * 60_000L)
                sync()
            }
        }
    }
    DisposableEffect(application, enabled, server) {
        val callback = object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) { if (enabled) scope.launch { sync() } }
            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
            override fun onActivityStarted(activity: Activity) {}
            override fun onActivityPaused(activity: Activity) {}
            override fun onActivityStopped(activity: Activity) {}
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
            override fun onActivityDestroyed(activity: Activity) {}
        }
        application?.registerActivityLifecycleCallbacks(callback)
        onDispose { application?.unregisterActivityLifecycleCallbacks(callback) }
    }
}

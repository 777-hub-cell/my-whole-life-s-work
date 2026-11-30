package com.aharane.studio.features.updates

import android.content.Context
import android.util.AtomicFile
import com.aharane.studio.core.library.LibraryCatalogueValidator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

class NativeUpdateStore(context: Context, server: String) {
    private val target = AtomicFile(File(context.applicationContext.filesDir,
        "updates-" + LibraryCatalogueValidator.sha256(server.toByteArray()) + ".json"))
    suspend fun read(): JSONObject = withContext(Dispatchers.IO) {
        runCatching { JSONObject(target.readFully().toString(Charsets.UTF_8)) }.getOrElse { JSONObject() }
    }
    suspend fun write(state: JSONObject) = withContext(Dispatchers.IO) {
        val stream = target.startWrite()
        try { stream.write(state.toString().toByteArray(Charsets.UTF_8)); target.finishWrite(stream) }
        catch (failure: Exception) { target.failWrite(stream); throw failure }
    }
}

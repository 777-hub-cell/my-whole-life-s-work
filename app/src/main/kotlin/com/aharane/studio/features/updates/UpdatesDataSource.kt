package com.aharane.studio.features.updates

import com.aharane.studio.core.library.LibraryCatalogue
import org.json.JSONObject

interface UpdatesDataSource {
    val serverCacheKey: String
    suspend fun cachedLibrary(account: String): LibraryCatalogue?
    suspend fun syncLibrary(account: String): LibraryCatalogue?
    suspend fun updateCentreStatus(): JSONObject
    suspend fun checkForUpdates(): JSONObject
    suspend fun applyRuntimeUpdate(releaseId: String, requestId: String): JSONObject
}

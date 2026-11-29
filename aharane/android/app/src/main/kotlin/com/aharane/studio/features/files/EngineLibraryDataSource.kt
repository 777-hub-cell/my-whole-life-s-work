package com.aharane.studio.features.files

import com.aharane.studio.core.library.LibraryCatalogue
import org.json.JSONObject

interface EngineLibraryDataSource {
    val serverCacheKey: String
    suspend fun cachedLibrary(account: String): LibraryCatalogue?
    suspend fun syncLibrary(account: String): LibraryCatalogue?
    suspend fun engineLibrary(): JSONObject
    suspend fun readEngine(id: String): JSONObject
    suspend fun createEngine(manifest: JSONObject, code: String): JSONObject
    suspend fun updateEngine(id: String, manifest: JSONObject, code: String, expectedVersion: Int, expectedRevision: Int = 0): JSONObject
    suspend fun engineCapabilities(id: String): JSONObject
    suspend fun runEngine(id: String, revision: Int, inputs: JSONObject): JSONObject
    suspend fun deleteEngine(id: String): JSONObject
}

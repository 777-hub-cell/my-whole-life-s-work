package com.aharane.studio.core.library

import android.content.Context
import android.util.AtomicFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/** Only declarative, checksum-verified definitions are persisted. No executable payload is loaded. */
data class LibraryCatalogue(val version: String, val payload: JSONObject, val envelope: JSONObject, val availability: JSONObject = JSONObject()) {
    val engines: List<JSONObject> get() = assets.filter { it.optString("kind") == "engine" }
    val nodes: List<JSONObject> get() = assets.filter { it.optString("kind") == "node" }
    private val assets: List<JSONObject> get() = payload.getJSONArray("assets").let { rows ->
        (0 until rows.length()).map { rows.getJSONObject(it) }
    }
    fun builderCategories(): JSONArray = JSONArray().apply {
        nodes.groupBy { it.getString("category") }.forEach { (category, definitions) ->
            put(JSONObject().put("category", category).put("nodes", JSONArray().apply {
                definitions.forEach { node ->
                    val capability = availability.optJSONObject(node.getString("nodeType"))
                    put(JSONObject(node.toString()).put("type", node.getString("nodeType")).put("version", 1)
                        .put("available", capability?.optBoolean("available", true) ?: true)
                        .put("unavailableReason", capability?.optString("reason").orEmpty()))
                }
            }))
        }
    }
}

object LibraryCatalogueValidator {
    private val controls = setOf("text", "multiline", "number", "boolean", "select", "list", "json", "media", "secret-reference")
    private val types = setOf("exec", "any", "string", "text", "number", "boolean", "json", "list", "image", "media", "message", "jid", "contact", "group", "object")
    private val hash = Regex("[a-f0-9]{64}")
    private val semver = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")
    fun validate(response: JSONObject): LibraryCatalogue {
        val envelope = response.optJSONObject("catalogue") ?: response
        require(envelope.keys().asSequence().all { it in setOf("schemaVersion", "catalogueVersion", "sha256", "payload") }) { "Unsupported Library envelope fields." }
        require(envelope.getInt("schemaVersion") == 1) { "Unsupported Library envelope version." }
        val payloadText = envelope.getString("payload")
        require(payloadText.toByteArray(Charsets.UTF_8).size <= 2 * 1024 * 1024) { "Library is too large." }
        val version = envelope.getString("catalogueVersion")
        val checksum = envelope.getString("sha256")
        require(hash.matches(version) && checksum == version && sha256(payloadText.toByteArray(Charsets.UTF_8)) == checksum) { "Library checksum verification failed." }
        val payload = JSONObject(payloadText)
        require(payload.keys().asSequence().all { it in setOf("schemaVersion", "minimumAppVersion", "assets") }) { "Unsupported Library payload fields." }
        require(payload.getInt("schemaVersion") == 1) { "Unsupported Library schema." }
        require(compatible(payload.getString("minimumAppVersion"))) { "Library requires a newer Android app." }
        val assets = payload.getJSONArray("assets")
        require(assets.length() <= 2000) { "Too many Library assets." }
        val ids = mutableSetOf<String>()
        val engines = mutableMapOf<String, JSONObject>()
        for (index in 0 until assets.length()) {
            val asset = assets.getJSONObject(index)
            val kind = asset.getString("kind")
            require(kind in setOf("engine", "node")) { "Unsupported Library asset kind; cached version retained." }
            val allowed = setOf("id", "kind", "name", "description", "category", "version", "schemaVersion", "minimumAppVersion", "accountScopes", "capabilities", "deprecated") +
                if (kind == "engine") setOf("operations") else setOf("nodeType", "engineId", "operationId", "ports", "configurationFields")
            require(asset.keys().asSequence().all { it in allowed }) { "Unsupported Library fields; cached version retained." }
            require(asset.getInt("schemaVersion") == 1 && compatible(asset.getString("minimumAppVersion"))) { "Incompatible Library asset." }
            require(ids.add(asset.getString("id")) && semver.matches(asset.getString("version"))) { "Invalid or duplicate Library asset." }
            require(asset.getString("name").length in 1..120 && asset.getString("description").length <= 4000) { "Invalid asset labels." }
            val capabilities = asset.getJSONArray("capabilities")
            require((0 until capabilities.length()).all { capabilities.getString(it).matches(Regex("[a-zA-Z][a-zA-Z0-9.:-]{0,100}")) }) { "Invalid capability metadata." }
            val scopes = asset.getJSONArray("accountScopes")
            require((0 until scopes.length()).all { scopes.getString(it) in setOf("private", "public") }) { "Invalid Library account scope." }
            if (kind == "engine") {
                engines[asset.getString("id")] = asset
                val operations = asset.getJSONArray("operations")
                for (op in 0 until operations.length()) {
                    val operation = operations.getJSONObject(op)
                    require(operation.keys().asSequence().all { it in setOf("id", "handlerId", "inputs", "outputs") }) { "Unsafe Engine operation." }
                    ports(operation.getJSONArray("inputs")); ports(operation.getJSONArray("outputs"))
                }
            } else {
                val nodePorts = asset.getJSONObject("ports")
                ports(nodePorts.getJSONArray("inputs")); ports(nodePorts.getJSONArray("outputs"))
                val fields = asset.getJSONArray("configurationFields")
                for (f in 0 until fields.length()) {
                    val field = fields.getJSONObject(f)
                    require(field.keys().asSequence().all { it in setOf("id", "label", "control", "required", "default", "options", "description", "minimum", "maximum") }) { "Unsafe configuration field." }
                    require(field.getString("control") in controls) { "This Library needs a newer configuration renderer." }
                }
            }
        }
        for (index in 0 until assets.length()) {
            val node = assets.getJSONObject(index)
            if (node.getString("kind") != "node") continue
            val engine = engines[node.getString("engineId")] ?: error("Node has no matching Engine.")
            val operations = engine.getJSONArray("operations")
            require((0 until operations.length()).any { operations.getJSONObject(it).getString("id") == node.getString("operationId") }) { "Node has no matching Engine operation." }
        }
        return LibraryCatalogue(version, payload, JSONObject(envelope.toString()), response.optJSONObject("availability") ?: JSONObject())
    }
    private fun ports(rows: JSONArray) {
        val ids = mutableSetOf<String>()
        for (i in 0 until rows.length()) {
            val p = rows.getJSONObject(i)
            require(p.keys().asSequence().all { it in setOf("id", "label", "type", "required") }) { "Unsupported port metadata." }
            require(ids.add(p.getString("id")) && p.getString("type") in types) { "Invalid or duplicate Library port." }
        }
    }
    private fun compatible(version: String): Boolean {
        require(semver.matches(version)) { "Invalid minimum app version." }
        val parts = version.split('.').map { it.toInt() }
        return parts[0] == 0 && (parts[1] < 1 || parts[1] == 1 && parts[2] == 0)
    }
    fun sha256(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 255) }
}

/** Atomic writes and a lock prevent a failed refresh from replacing the last valid snapshot. */
class LibraryCatalogueRepository(context: Context) {
    private val directory = File(context.applicationContext.filesDir, "library-catalogue")
    private val mutex = Mutex()
    private fun file(server: String, account: String): AtomicFile {
        require(server.isNotBlank() && account in setOf("private", "public"))
        directory.mkdirs()
        return AtomicFile(File(directory, LibraryCatalogueValidator.sha256((server + "\n" + account).toByteArray()) + ".json"))
    }
    suspend fun cached(server: String, account: String): LibraryCatalogue? = withContext(Dispatchers.IO) {
        mutex.withLock {
            runCatching { LibraryCatalogueValidator.validate(JSONObject(file(server, account).readFully().toString(Charsets.UTF_8))) }.getOrNull()
        }
    }
    suspend fun save(server: String, account: String, response: JSONObject): LibraryCatalogue = withContext(Dispatchers.IO) {
        val valid = LibraryCatalogueValidator.validate(response)
        mutex.withLock {
            val target = file(server, account)
            val output = target.startWrite()
            try {
                output.write(valid.envelope.toString().toByteArray(Charsets.UTF_8))
                target.finishWrite(output)
            } catch (failure: Exception) {
                target.failWrite(output)
                throw failure
            }
        }
        valid
    }
}

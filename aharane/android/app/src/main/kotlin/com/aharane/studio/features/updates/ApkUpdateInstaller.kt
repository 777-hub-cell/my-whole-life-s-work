package com.aharane.studio.features.updates

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import com.aharane.studio.core.library.LibraryCatalogueValidator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

data class ApkIdentity(val packageId: String, val versionCode: Long, val debuggable: Boolean, val certificates: Set<String>)

object ApkUpdatePolicy {
    fun validate(installed: ApkIdentity, candidate: ApkIdentity, expectedVersion: Long, expectedCertificate: String, signing: String) {
        require(installed.packageId == "com.aharane.studio" && candidate.packageId == installed.packageId) { "APK package does not match Aharane." }
        require(candidate.versionCode == expectedVersion && candidate.versionCode > installed.versionCode) { "APK version must be newer than the installed app." }
        require(expectedCertificate.matches(Regex("[a-f0-9]{64}"))) { "Invalid signing certificate metadata." }
        require(candidate.certificates == setOf(expectedCertificate) && expectedCertificate in installed.certificates) { "APK signing identity does not match the installed app." }
        require(candidate.debuggable == installed.debuggable && (signing == "debug") == candidate.debuggable && signing in setOf("debug", "release")) { "Debug and release APKs cannot be mixed." }
    }
}

/** Downloads only an approved HTTPS manifest candidate; Android obtains the user's installation consent. */
class ApkUpdateInstaller(private val context: Context) {
    private fun identity(info: android.content.pm.PackageInfo): ApkIdentity {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners.orEmpty() else {
            @Suppress("DEPRECATION")
            info.signatures.orEmpty()
        }
        return ApkIdentity(
            info.packageName,
            if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            },
            (info.applicationInfo?.flags ?: 0) and ApplicationInfo.FLAG_DEBUGGABLE != 0,
            signatures.map { LibraryCatalogueValidator.sha256(it.toByteArray()) }.toSet()
        )
    }
    @Suppress("DEPRECATION")
    private fun flags() = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

    suspend fun downloadAndValidate(manifest: JSONObject, onStage: suspend (String) -> Unit): File = withContext(Dispatchers.IO) {
        require(manifest.optBoolean("available") && manifest.optString("status") == "approved") { "No approved APK is available." }
        require(manifest.getString("packageId") == "com.aharane.studio") { "Wrong APK package." }
        val expectedHash = manifest.getString("sha256")
        require(expectedHash.matches(Regex("[a-f0-9]{64}"))) { "APK checksum metadata is invalid." }
        val expectedCertificate = manifest.getString("certificateSha256")
        val expectedVersion = manifest.getLong("versionCode")
        val manager = context.packageManager
        val installed = identity(manager.getPackageInfo(context.packageName, flags()))
        require(expectedVersion > installed.versionCode && expectedCertificate in installed.certificates) { "Approved APK is incompatible with this installation." }
        val url = URL(manifest.getString("url"))
        require(url.protocol == "https" && url.host.isNotBlank() && url.userInfo == null && url.ref == null) { "APK source must be HTTPS." }
        val directory = File(context.filesDir, "approved-apk").apply { mkdirs() }
        val partial = File(directory, "candidate.part")
        val target = File(directory, "candidate.apk")
        onStage("downloading")
        val connection = (url.openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 15_000
            readTimeout = 30_000
            useCaches = false
            setRequestProperty("Accept", "application/vnd.android.package-archive")
        }
        try {
            require(connection.responseCode == 200) { "APK download failed or redirected. Check for updates again." }
            val expectedSize = manifest.optLong("downloadBytes", 0)
            var bytes = 0L
            connection.inputStream.use { input ->
                partial.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        bytes += count
                        require(bytes <= 250L * 1024 * 1024) { "APK exceeds the permitted download size." }
                        output.write(buffer, 0, count)
                    }
                }
            }
            require(bytes > 0 && (expectedSize <= 0 || bytes == expectedSize)) { "APK download is incomplete." }
            onStage("validating")
            val actualHash = partial.inputStream().use { input ->
                val digest = java.security.MessageDigest.getInstance("SHA-256")
                val buffer = ByteArray(64 * 1024)
                while (true) { val count = input.read(buffer); if (count < 0) break; digest.update(buffer, 0, count) }
                digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
            }
            require(actualHash == expectedHash) { "APK checksum verification failed." }
            val archive = manager.getPackageArchiveInfo(partial.absolutePath, flags()) ?: error("APK could not be inspected.")
            ApkUpdatePolicy.validate(installed, identity(archive), expectedVersion, expectedCertificate, manifest.getString("signing"))
            require(partial.renameTo(target)) { "Could not stage the validated APK." }
            target
        } finally {
            connection.disconnect()
            partial.delete()
        }
    }

    fun installationIntent(file: File): Intent {
        require(file.canonicalFile.parentFile == File(context.filesDir, "approved-apk").canonicalFile && file.isFile) { "Invalid approved APK path." }
        val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
        return Intent(Intent.ACTION_INSTALL_PACKAGE).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

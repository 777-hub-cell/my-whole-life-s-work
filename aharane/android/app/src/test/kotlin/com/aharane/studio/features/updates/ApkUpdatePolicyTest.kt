package com.aharane.studio.features.updates

import org.junit.Assert.assertThrows
import org.junit.Test
import java.net.URL

class ApkUpdatePolicyTest {
    private val cert = "a".repeat(64)
    private val installed = ApkIdentity("com.aharane.studio", 7L, false, setOf(cert))
    private val candidate = installed.copy(versionCode = 8L)
    @Test fun acceptsOnlyBoundedGitHubReleaseAssetRedirects() {
        val source = URL("https://github.com/777-hub-cell/my-whole-life-s-work/releases/download/v0.1.1/app-release.apk")
        ApkDownloadPolicy.validateSource(source)
        val asset = "https://release-assets.githubusercontent.com/github-production-release-asset/1438834223/1234/app.apk?signature=opaque"
        org.junit.Assert.assertEquals("release-assets.githubusercontent.com", ApkDownloadPolicy.redirect(source, asset, 1).host)
        listOf(
            "http://release-assets.githubusercontent.com/github-production-release-asset/1438834223/x",
            "https://evil.example/app.apk",
            "https://github.com/other/repo/releases/download/v1/app.apk",
            "https://release-assets.githubusercontent.com/github-production-release-asset/9999/x",
            "https://user:password@release-assets.githubusercontent.com/github-production-release-asset/1438834223/x",
            "https://release-assets.githubusercontent.com:444/github-production-release-asset/1438834223/x"
        ).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { ApkDownloadPolicy.redirect(source, invalid, 1) }
        }
        assertThrows(IllegalArgumentException::class.java) { ApkDownloadPolicy.redirect(source, asset, 4) }
        assertThrows(IllegalArgumentException::class.java) { ApkDownloadPolicy.validateSource(URL(asset)) }
    }
    @Test fun permitsNewerMatchingSignedRelease() {
        ApkUpdatePolicy.validate(installed, candidate, 8L, cert, "release")
    }
    @Test fun rejectsWrongPackageDowngradeWrongVersionAndCertificate() {
        listOf(
            candidate.copy(packageId = "other.app"),
            candidate.copy(versionCode = 7L),
            candidate.copy(versionCode = 9L),
            candidate.copy(certificates = setOf("b".repeat(64))),
            candidate.copy(certificates = emptySet())
        ).forEach { invalid ->
            assertThrows(IllegalArgumentException::class.java) { ApkUpdatePolicy.validate(installed, invalid, 8L, cert, "release") }
        }
    }
    @Test fun rejectsDebugReleaseMismatchAndUntrustedMetadata() {
        assertThrows(IllegalArgumentException::class.java) { ApkUpdatePolicy.validate(installed, candidate.copy(debuggable = true), 8L, cert, "debug") }
        assertThrows(IllegalArgumentException::class.java) { ApkUpdatePolicy.validate(installed, candidate, 8L, cert, "debug") }
        assertThrows(IllegalArgumentException::class.java) { ApkUpdatePolicy.validate(installed, candidate, 8L, "b".repeat(64), "release") }
    }
}

package com.aharane.studio.features.updates

import org.junit.Assert.assertThrows
import org.junit.Test

class ApkUpdatePolicyTest {
    private val cert = "a".repeat(64)
    private val installed = ApkIdentity("com.aharane.studio", 7L, false, setOf(cert))
    private val candidate = installed.copy(versionCode = 8L)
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

package com.example

import com.example.model.VaultBucket
import com.example.service.PluginScanner
import com.example.vault.VaultCryptoManager
import com.example.vault.VaultRepository
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.io.path.createTempDirectory

class VaultAndPluginArchitectureTest {

    @Test
    fun `vault layout creates nomedia files and aes gcm encrypts and decrypts payload`() {
        val botDir = createTempDirectory("botengine-vault-test").toFile()
        try {
            val vaultDir = VaultRepository.ensureVaultLayout(botDir)
            assertTrue(File(vaultDir, ".nomedia").exists())
            assertTrue(File(vaultDir, "view_once/.nomedia").exists())
            assertTrue(File(vaultDir, "deleted/.nomedia").exists())
            assertTrue(File(vaultDir, "saved_media/.nomedia").exists())
            assertTrue(File(vaultDir, "saved_media/image/.nomedia").exists())
            assertTrue(File(vaultDir, "saved_media/video/.nomedia").exists())
            assertTrue(File(vaultDir, "saved_media/audio/.nomedia").exists())
            assertTrue(File(vaultDir, "notes/.nomedia").exists())

            val secretBytes = "VIEW_ONCE_JPEG_BINARY_PAYLOAD".toByteArray(Charsets.UTF_8)
            val encrypted = VaultCryptoManager.encrypt(secretBytes, vaultDir)
            assertTrue(encrypted.size > 12 + secretBytes.size)
            assertFalse(encrypted.contentEquals(secretBytes))

            val decrypted = VaultCryptoManager.decrypt(encrypted, vaultDir, "keystore-gcm")
            assertArrayEquals(secretBytes, decrypted)
        } finally {
            botDir.deleteRecursively()
        }
    }

    @Test
    fun `vault decrypts offline node-gcm ciphertext with node fallback key`() {
        val botDir = createTempDirectory("botengine-nodegcm-test").toFile()
        try {
            val vaultDir = VaultRepository.ensureVaultLayout(botDir)
            val rawKey = ByteArray(32).also { SecureRandom().nextBytes(it) }
            File(vaultDir, ".node_vault.key").writeText(
                rawKey.joinToString("") { "%02x".format(it) }
            )

            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(rawKey, "AES"), GCMParameterSpec(128, iv))
            val plain = "REVOKED_MESSAGE_BYTES".toByteArray(Charsets.UTF_8)
            val encryptedPayload = cipher.doFinal(plain)
            val blob = iv + encryptedPayload

            val decrypted = VaultCryptoManager.decrypt(blob, vaultDir, "node-gcm")
            assertArrayEquals(plain, decrypted)
        } finally {
            botDir.deleteRecursively()
        }
    }

    @Test
    fun `command organizer groups plugins into canonical folders and scans categories`() {
        val botDir = createTempDirectory("botengine-org-test").toFile()
        try {
            File(botDir, "plugins/group").mkdirs()
            File(botDir, "plugins/group/antilink.js")
                .writeText("module.exports = { name: 'antilink', category: 'group', async execute() {} };")
            File(botDir, "plugins/utility/ping").mkdirs()
            File(botDir, "plugins/utility/ping/index.js")
                .writeText("module.exports = { name: 'ping', category: 'utility', async execute() {} };")
            File(botDir, "config.js").writeText(
                "module.exports = { BOT_NAME: process.env.BOT_NAME || 'Nancy-Bot', OWNER_NUMBER: process.env.OWNER_NUMBER || '923001234567', PREFIX: process.env.PREFIX || '!' };"
            )

            val organizedCount = PluginScanner.organizePluginsIntoCommands(botDir) { _, _, _ -> }
            assertEquals(2, organizedCount)
            assertTrue(File(botDir, "commands/groups/antilink.js").exists())
            assertTrue(File(botDir, "commands/utilities/ping.js").exists())
            assertTrue(File(botDir, "commands/vault").isDirectory)

            val counts = PluginScanner.scanCounts(botDir)
            assertEquals(2, counts.pluginFiles)
            assertEquals(2, counts.organizedCommandFiles)

            val categories = PluginScanner.scanCategories(botDir)
            assertTrue(categories.any { it.key == "group" })
            assertTrue(categories.any { it.key == "utility" })

            val profile = PluginScanner.readProfileDefaultsFromConfigJs(botDir)
            assertEquals("Nancy-Bot", profile.botName)
            assertEquals("923001234567", profile.ownerNumber)
            assertEquals("!", profile.prefix)

            assertEquals(VaultBucket.VIEW_ONCE, VaultBucket.fromString("view_once"))
            assertEquals(VaultBucket.DELETED, VaultBucket.fromString("deleted"))
            assertEquals(VaultBucket.NOTES, VaultBucket.fromString("notes"))
        } finally {
            botDir.deleteRecursively()
        }
    }

    @Test
    fun `env file manager preserves comments creates backup masks secrets and validates syntax`() {
        val botDir = createTempDirectory("botengine-env-test").toFile()
        try {
            val envFile = File(botDir, ".env")
            envFile.writeText(
                "# Custom header\n" +
                    "BOT_NAME=Nancy-Bot\n" +
                    "AUTO_READ=false\n" +
                    "OPENAI_API_KEY=sk-secret123\n"
            )

            val (updated, snapAfterSet) = com.example.service.EnvFileManager.setVar(botDir, "auto_read", "true")
            assertEquals("AUTO_READ", updated.key)
            assertEquals("true", updated.value)
            assertEquals(com.example.model.EnvVarCategory.BOOLEAN, updated.category)
            assertTrue(snapAfterSet.hasBackup)
            assertTrue(envFile.readText().contains("# Custom header"))
            assertTrue(File(botDir, ".env.bak").readText().contains("AUTO_READ=false"))

            assertEquals("*** (masked)", com.example.service.EnvFileManager.maskLogValue("OPENAI_API_KEY", "sk-secret123"))
            assertEquals("true", com.example.service.EnvFileManager.maskLogValue("AUTO_READ", "true"))

            val maskedClipboard = com.example.service.EnvFileManager.exportTextForClipboard(snapAfterSet.rawText, maskSecrets = true)
            assertFalse(maskedClipboard.contains("sk-secret123"))
            assertTrue(maskedClipboard.contains("OPENAI_API_KEY=••••••••"))

            val (_, issues) = com.example.service.EnvFileManager.parseRawEnv("GOOD_KEY=1\nMALFORMED_LINE\n")
            assertEquals(1, issues.size)
            assertEquals(2, issues.first().lineNumber)

            val restored = com.example.service.EnvFileManager.restoreBackup(botDir)
            assertEquals("false", restored.entries.first { it.key == "AUTO_READ" }.value)
        } finally {
            botDir.deleteRecursively()
        }
    }

    @Test
    fun `env file manager auto detects Nancy-Bot variables and deletes safely`() {
        val botDir = createTempDirectory("botengine-env-detect-test").toFile()
        try {
            File(botDir, "plugins").mkdirs()
            File(botDir, "plugins/test.js").writeText("const v = process.env.CUSTOM_BOT_ENDPOINT;")
            val detected = com.example.service.EnvFileManager.detectBotEnvKeys(botDir)
            assertTrue(detected.contains("CUSTOM_BOT_ENDPOINT"))
            assertTrue(detected.contains("PREFIX"))
            assertTrue(detected.contains("GEMINI_API_KEY"))

            com.example.service.EnvFileManager.ensureEnvFile(botDir)
            com.example.service.EnvFileManager.setVar(botDir, "CUSTOM_VAR", "hello")
            val (existed, afterDel) = com.example.service.EnvFileManager.deleteVar(botDir, "CUSTOM_VAR")
            assertTrue(existed)
            assertFalse(afterDel.entries.any { it.key == "CUSTOM_VAR" })
        } finally {
            botDir.deleteRecursively()
        }
    }

    @Test
    fun `auth status exposes honest inactive error when Baileys runtime is absent`() {
        val status = com.example.model.WhatsAppAuthStatus(
            state = "disconnected",
            error = com.example.service.LocalBotServer.BAILEYS_INACTIVE_ERROR
        )
        assertEquals("disconnected", status.state)
        assertEquals("", status.qr)
        assertEquals("", status.pairingCode)
        assertTrue(status.error.contains("Termux Mode"))
        assertTrue(status.error.contains("node index.js"))
    }

    @Test
    fun `terminal emulator renders ANSI SGR colors cursor clear and Baileys output cleanly`() {
        val emulator = com.termux.terminal.TerminalEmulator(initialColumns = 40, initialRows = 10)
        emulator.appendSystemLine("\u001B[1;32mNancy Bot Pairing Code: ABCD-1234\u001B[0m")
        emulator.appendSystemLine("███ ▀▄█")

        val snap = emulator.snapshot()
        assertEquals("Nancy Bot Pairing Code: ABCD-1234", snap.visibleRows[0].toPlainText())
        assertEquals("███ ▀▄█", snap.visibleRows[1].toPlainText())
        assertEquals(0xFF9BE74A.toInt().let { _ -> snap.visibleRows[0].cells[0].bold }, true)
        assertEquals(0xFF7ED321.toInt(), snap.visibleRows[0].cells[0].fgColor)

        emulator.clearAll()
        assertEquals("", emulator.exportAllText())

        assertEquals(
            "https://github.com/termux/termux-packages/releases/latest/download/bootstrap-aarch64.zip",
            com.example.service.TermuxBootstrapInstaller.bootstrapUrlForArch("aarch64")
        )
    }

    @Test
    fun `auto setup pipeline checks arm64 abi and detects completed steps for instant skip`() {
        assertTrue(com.example.service.TermuxBootstrapInstaller.shouldProceedOnAbi(arrayOf("arm64-v8a", "armeabi-v7a")))
        assertFalse(com.example.service.TermuxBootstrapInstaller.shouldProceedOnAbi(arrayOf("x86_64", "x86")))
        assertFalse(com.example.service.TermuxBootstrapInstaller.shouldProceedOnAbi(emptyArray()))

        val sandbox = createTempDirectory("botengine-autosetup-test").toFile()
        try {
            val usrDir = File(sandbox, "usr")
            val botDir = File(sandbox, "nancy-bot")
            assertFalse(com.example.service.AutoSetupPipeline.hasBootstrapBinaries(usrDir))
            assertFalse(com.example.service.AutoSetupPipeline.hasToolchainPackages(usrDir))
            assertFalse(com.example.service.AutoSetupPipeline.hasClonedBot(botDir))
            assertFalse(com.example.service.AutoSetupPipeline.hasNodeModules(botDir))

            File(usrDir, "bin").mkdirs()
            File(usrDir, "bin/bash").writeText("#!/bin/sh\n")
            assertTrue(com.example.service.AutoSetupPipeline.hasBootstrapBinaries(usrDir))
            assertFalse(com.example.service.AutoSetupPipeline.hasToolchainPackages(usrDir))

            File(usrDir, "bin/git").writeText("#!/bin/sh\n")
            File(usrDir, "bin/node").writeText("#!/bin/sh\n")
            assertTrue(com.example.service.AutoSetupPipeline.hasToolchainPackages(usrDir))

            File(botDir, "node_modules/baileys").mkdirs()
            File(botDir, "index.js").writeText("console.log('nancy');")
            assertTrue(com.example.service.AutoSetupPipeline.hasClonedBot(botDir))
            assertTrue(com.example.service.AutoSetupPipeline.hasNodeModules(botDir))
        } finally {
            sandbox.deleteRecursively()
        }
    }

    @Test
    fun `auto setup retryStep recovers after transient errors up to 3 attempts`() {
        var attempts = 0
        val logs = mutableListOf<String>()
        val result = kotlinx.coroutines.runBlocking {
            com.example.service.AutoSetupPipeline.retryStep(
                stepName = "transient test",
                maxAttempts = 3,
                delayMs = 1L,
                onTerminalLine = { logs.add(it) },
                onLog = { _, _, _ -> }
            ) {
                attempts++
                if (attempts < 3) {
                    Result.failure(IllegalStateException("network timeout $attempts"))
                } else {
                    Result.success("ok")
                }
            }
        }
        assertTrue(result.isSuccess)
        assertEquals("ok", result.getOrNull())
        assertEquals(3, attempts)
        assertTrue(logs.any { it.contains("attempt 1/3 failed") })
        assertTrue(logs.any { it.contains("attempt 2/3 failed") })
    }

    @Test
    fun `node tar root stripping and commons-compress extraction handles long paths and dot-slash`() {
        assertEquals(
            "bin/node",
            com.example.service.BotSetupManager.stripNodeTarRoot("./node-v20.11.0-linux-arm64/bin/node")
        )
        assertEquals(
            "lib/node_modules/npm/node_modules/emoji-regex/es2015/index.js",
            com.example.service.BotSetupManager.stripNodeTarRoot(
                "node-v20.11.0-linux-arm64/lib/node_modules/npm/node_modules/emoji-regex/es2015/index.js"
            )
        )
        assertEquals("", com.example.service.BotSetupManager.stripNodeTarRoot("node-v20.11.0-linux-arm64/"))

        val sandbox = createTempDirectory("botengine-nodetar-test").toFile()
        try {
            val tarGzBytes = java.io.ByteArrayOutputStream()
            org.apache.commons.compress.compressors.gzip.GzipCompressorOutputStream(tarGzBytes).use { gzip ->
                org.apache.commons.compress.archivers.tar.TarArchiveOutputStream(gzip).use { tar ->
                    tar.setLongFileMode(org.apache.commons.compress.archivers.tar.TarArchiveOutputStream.LONGFILE_POSIX)

                    val nodeBytes = "#!/bin/sh\necho v20.11.0\n".toByteArray()
                    val nodeEntry = org.apache.commons.compress.archivers.tar.TarArchiveEntry(
                        "./node-v20.11.0-linux-arm64/bin/node"
                    ).apply {
                        size = nodeBytes.size.toLong()
                        mode = 493
                    }
                    tar.putArchiveEntry(nodeEntry)
                    tar.write(nodeBytes)
                    tar.closeArchiveEntry()

                    val longPath =
                        "node-v20.11.0-linux-arm64/lib/node_modules/npm/node_modules/emoji-regex/es2015/text.js"
                    assertTrue(longPath.length > 85)
                    val jsBytes = "module.exports = /emoji/;\n".toByteArray()
                    val jsEntry = org.apache.commons.compress.archivers.tar.TarArchiveEntry(longPath).apply {
                        size = jsBytes.size.toLong()
                        mode = 420
                    }
                    tar.putArchiveEntry(jsEntry)
                    tar.write(jsBytes)
                    tar.closeArchiveEntry()
                }
            }

            val usrDir = File(sandbox, "usr")
            val lines = mutableListOf<String>()
            val extracted = com.example.service.BotSetupManager.extractNodeTarGz(
                input = tarGzBytes.toByteArray().inputStream(),
                destUsrDir = usrDir,
                onTerminalLine = { lines.add(it) }
            )

            assertEquals(2, extracted)
            assertFalse(File(usrDir, "node-v20.11.0-linux-arm64").exists())
            val nodeFile = File(usrDir, "bin/node")
            assertTrue(nodeFile.exists())
            assertTrue(nodeFile.canExecute())
            val emojiFile = File(usrDir, "lib/node_modules/npm/node_modules/emoji-regex/es2015/text.js")
            assertTrue(emojiFile.exists())
            assertTrue(emojiFile.isFile)
            assertTrue(lines.any { it.contains("node.exists=true") })
        } finally {
            sandbox.deleteRecursively()
        }
    }

    @Test
    fun `preflight detects glibc interpreter and error=2 without retrying`() {
        assertTrue(
            com.example.service.AutoSetupPipeline.isError2OrGlibcMismatch(
                "Cannot run program \"/data/user/0/app/files/usr/bin/node\": error=2, No such file or directory"
            )
        )
        assertFalse(com.example.service.AutoSetupPipeline.isError2OrGlibcMismatch("HTTP 503 Service Unavailable"))

        val sandbox = createTempDirectory("botengine-elf-test").toFile()
        try {
            val glibcBin = File(sandbox, "node-glibc")
            val elfHeader = ByteArray(128)
            "/lib/ld-linux-aarch64.so.1".toByteArray().copyInto(elfHeader, destinationOffset = 64)
            glibcBin.writeBytes(elfHeader)
            assertTrue(com.example.service.AutoSetupPipeline.hasGlibcElfInterpreter(glibcBin))

            val bionicBin = File(sandbox, "node-bionic")
            val bionicHeader = ByteArray(128)
            "/system/bin/linker64".toByteArray().copyInto(bionicHeader, destinationOffset = 64)
            bionicBin.writeBytes(bionicHeader)
            assertFalse(com.example.service.AutoSetupPipeline.hasGlibcElfInterpreter(bionicBin))
        } finally {
            sandbox.deleteRecursively()
        }
    }

    @Test
    fun `console timestamped log dump combines logs and terminal buffer cleanly`() {
        val entries = listOf(
            com.example.model.LogEntry(
                id = "1",
                ts = "12:00:01",
                level = com.example.model.LogLevel.ERROR,
                tag = "AUTO_SETUP",
                msg = "Step 4/5 failed"
            )
        )
        val dump = com.example.ui.screens.buildTimestampedLogDump(entries, "$ node -v\nv20.11.0")
        assertTrue(dump.contains("[12:00:01] [ERROR/AUTO_SETUP] Step 4/5 failed"))
        assertTrue(dump.contains("=== LIVE TERMINAL OUTPUT ==="))
        assertTrue(dump.contains("v20.11.0"))
    }

    @Test
    fun `node bridge detects libnode so in nativeLibraryDir and bypasses glibc pipeline when bundled`() {
        val sandbox = createTempDirectory("botengine-libnode-test").toFile()
        try {
            assertFalse(com.example.service.NodeBridge.isLibNodePresentInDir(null))
            assertFalse(com.example.service.NodeBridge.isLibNodePresentInDir(sandbox))

            val libNode = File(sandbox, "libnode.so")
            libNode.writeBytes(ByteArray(0))
            assertFalse(com.example.service.NodeBridge.isLibNodePresentInDir(sandbox))

            libNode.writeBytes(byteArrayOf(0x7f, 'E'.code.toByte(), 'L'.code.toByte(), 'F'.code.toByte()))
            assertTrue(com.example.service.NodeBridge.isLibNodePresentInDir(sandbox))

            assertTrue(com.example.service.AutoSetupPipeline.shouldSkipGlibcNodeDownload(hasBundledLibNode = true))
            assertFalse(com.example.service.AutoSetupPipeline.shouldSkipGlibcNodeDownload(hasBundledLibNode = false))
            assertTrue(com.example.service.AutoSetupPipeline.shouldUseLibNodeLaunch(hasBundledLibNode = true))
            assertFalse(com.example.service.AutoSetupPipeline.shouldUseLibNodeLaunch(hasBundledLibNode = false))
            assertEquals(
                "[INFO] Native Android Bionic libnode.so detected!",
                com.example.service.NodeBridge.LIBNODE_DETECTED_LOG
            )
        } finally {
            sandbox.deleteRecursively()
        }
    }

    @Test
    fun `setup state guard crash logger workspace check sh hints and port check behave safely`() {
        // 1. SetupStateGuard recovery when interrupted mid-step
        val interrupted = com.example.service.SetupStateGuard.recoverFromValues(
            inProgress = true,
            lastCompletedStep = 1,
            lastError = null,
            crashFallback = null
        )
        assertTrue(interrupted != null)
        assertFalse(interrupted!!.isRunning)
        assertTrue(interrupted.canResume)
        assertTrue(interrupted.stepLabel.contains("Step 2/5"))

        val cleanState = com.example.service.SetupStateGuard.recoverFromValues(
            inProgress = false,
            lastCompletedStep = 5,
            lastError = null,
            crashFallback = null
        )
        assertEquals(null, cleanState)

        // 2. CrashLogger report formatting
        val report = com.example.service.CrashLogger.formatCrashReport(
            header = "Step 1/5 (Install Terminal Bootstrap) failed",
            throwable = IllegalStateException("Disk full test")
        )
        assertTrue(report.contains("BOTENGINE CRASH REPORT"))
        assertTrue(report.contains("IllegalStateException: Disk full test"))

        // 3. Nancy workspace validation
        val sandbox = createTempDirectory("botengine-workspace-test").toFile()
        try {
            assertFalse(com.example.service.BotSetupManager.isNancyWorkspaceValid(sandbox))
            File(sandbox, "index.js").writeText("console.log('ready');")
            File(sandbox, "package.json").writeText("{bad json")
            File(sandbox, "plugins").mkdirs()
            assertFalse(com.example.service.BotSetupManager.isValidPackageJson(File(sandbox, "package.json")))
            assertFalse(com.example.service.BotSetupManager.isNancyWorkspaceValid(sandbox))

            File(sandbox, "package.json").writeText("""{"name":"nancy-bot","dependencies":{}}""")
            assertTrue(com.example.service.BotSetupManager.isValidPackageJson(File(sandbox, "package.json")))
            assertTrue(com.example.service.BotSetupManager.isNancyWorkspaceValid(sandbox))
        } finally {
            sandbox.deleteRecursively()
        }

        // 4. TerminalSession sh command hints
        assertTrue(
            com.termux.terminal.TerminalSession.buildAndroidShHint("node index.js", usingTermuxBootstrap = false)!!
                .contains("Start Bot")
        )
        assertTrue(
            com.termux.terminal.TerminalSession.buildAndroidShHint("git clone foo", usingTermuxBootstrap = false)!!
                .contains("Setup / Clone Nancy-Bot")
        )
        assertTrue(
            com.termux.terminal.TerminalSession.buildAndroidShHint("npm install", usingTermuxBootstrap = false)!!
                .contains("Install Packages")
        )
        assertEquals(null, com.termux.terminal.TerminalSession.buildAndroidShHint("ls -la", usingTermuxBootstrap = false))
        assertEquals(null, com.termux.terminal.TerminalSession.buildAndroidShHint("node index.js", usingTermuxBootstrap = true))

        // 5. Real port listening check
        val server = java.net.ServerSocket(0)
        try {
            val port = server.localPort
            assertTrue(com.example.service.BotServiceController.isPortListening("127.0.0.1", port))
            server.close()
            assertFalse(com.example.service.BotServiceController.isPortListening("127.0.0.1", port))
        } finally {
            runCatching { server.close() }
        }
    }

    @Test
    fun `update manager compares versions streams progress and validates apk headers`() {
        assertEquals(listOf(1, 2, 3), com.example.service.UpdateManager.parseSemVerParts("v1.2.3+5"))
        assertEquals(emptyList<Int>(), com.example.service.UpdateManager.parseSemVerParts("latest"))
        assertEquals(5L, com.example.service.UpdateManager.extractRemoteVersionCode("v1.2.3+5", ""))
        assertEquals(12L, com.example.service.UpdateManager.extractRemoteVersionCode("v1.2.0", "versionCode: 12"))

        // Semantic upgrade & explicit versionCode upgrade
        assertTrue(
            com.example.service.UpdateManager.evaluateUpdateAvailability(
                remoteTag = "v1.1.0",
                remoteVersionCode = null,
                remoteTimestampMs = null,
                localVersionName = "1.0",
                localVersionCode = 1L,
                localLastUpdateTimeMs = 1_000_000L
            )
        )
        assertFalse(
            com.example.service.UpdateManager.evaluateUpdateAvailability(
                remoteTag = "v1.0.0",
                remoteVersionCode = 1L,
                remoteTimestampMs = null,
                localVersionName = "1.0",
                localVersionCode = 1L,
                localLastUpdateTimeMs = 1_000_000L
            )
        )
        assertTrue(
            com.example.service.UpdateManager.evaluateUpdateAvailability(
                remoteTag = "v1.0.0+2",
                remoteVersionCode = 2L,
                remoteTimestampMs = null,
                localVersionName = "1.0",
                localVersionCode = 1L,
                localLastUpdateTimeMs = 1_000_000L
            )
        )
        // Rolling 'latest' tag uses timestamp newer than local lastUpdateTime + skew
        assertTrue(
            com.example.service.UpdateManager.evaluateUpdateAvailability(
                remoteTag = "latest",
                remoteVersionCode = null,
                remoteTimestampMs = 2_000_000L,
                localVersionName = "1.0",
                localVersionCode = 1L,
                localLastUpdateTimeMs = 1_000_000L
            )
        )
        assertFalse(
            com.example.service.UpdateManager.evaluateUpdateAvailability(
                remoteTag = "latest",
                remoteVersionCode = null,
                remoteTimestampMs = 1_050_000L,
                localVersionName = "1.0",
                localVersionCode = 1L,
                localLastUpdateTimeMs = 1_000_000L
            )
        )

        // APK magic header check + ProgressResponseBody streaming check
        val sandbox = createTempDirectory("botengine-update-test").toFile()
        try {
            val badFile = File(sandbox, "not-an-apk.html").apply { writeText("<html>404</html>") }
            assertFalse(com.example.service.UpdateManager.hasValidApkMagicHeader(badFile))

            val apkFile = File(sandbox, "BotEngine-latest.apk").apply {
                writeBytes(byteArrayOf(0x50, 0x4B, 0x03, 0x04, 0x14, 0x00))
            }
            assertTrue(com.example.service.UpdateManager.hasValidApkMagicHeader(apkFile))

            val payload = ByteArray(1024) { 0x41 }
            val rawBody = okhttp3.ResponseBody.create(null, payload)
            var lastBytes = 0L
            var lastTotal = 0L
            val progressBody = com.example.service.ProgressResponseBody(rawBody) { read, total ->
                lastBytes = read
                lastTotal = total
            }
            val readAll = progressBody.bytes()
            assertEquals(1024, readAll.size)
            assertEquals(1024L, lastBytes)
            assertEquals(1024L, lastTotal)
        } finally {
            sandbox.deleteRecursively()
        }

        val defaultState = com.example.model.AppUpdateState()
        assertEquals(com.example.service.UpdateManager.DEFAULT_APK_DOWNLOAD_URL, defaultState.downloadUrlInput)
    }

    @Test
    fun `step 5 circuit breaker halts crash loop at two failures and allows single retry`() {
        val singleCrash = com.example.service.SetupStateGuard.recoverFromValues(
            inProgress = true,
            lastCompletedStep = 4,
            lastError = null,
            crashFallback = null,
            step5CrashCount = 1
        )
        assertTrue(singleCrash != null)
        assertFalse(singleCrash!!.circuitBreakerTripped)
        assertTrue(singleCrash.canResume)
        assertEquals(1, singleCrash.step5CrashCount)

        val tripped = com.example.service.SetupStateGuard.recoverFromValues(
            inProgress = true,
            lastCompletedStep = 4,
            lastError = null,
            crashFallback = null,
            step5CrashCount = 2
        )
        assertTrue(tripped != null)
        assertTrue(tripped!!.circuitBreakerTripped)
        assertFalse(tripped.canResume)
        assertFalse(tripped.isRunning)
        assertEquals(2, tripped.step5CrashCount)
        assertEquals(com.example.service.SetupStateGuard.CIRCUIT_BREAKER_MESSAGE, tripped.errorMessage)

        val defaultSetup = com.example.model.AutoSetupState()
        assertEquals(0, defaultSetup.step5CrashCount)
        assertFalse(defaultSetup.circuitBreakerTripped)
    }

    @Test
    fun `port 3000 timeout is 90s with 1500ms polling and cancellation is rethrown cleanly`() {
        assertEquals(90_000L, com.example.service.BotServiceController.PORT_3000_READY_TIMEOUT_MS)
        assertEquals(1_500L, com.example.service.BotServiceController.PORT_3000_POLL_INTERVAL_MS)
        assertTrue(
            com.example.service.BotServiceController.shouldPreserveRunningNodeOnTimeout(
                runtimeAlive = true,
                logRecentlyUpdated = false
            )
        )
        assertTrue(
            com.example.service.BotServiceController.shouldPreserveRunningNodeOnTimeout(
                runtimeAlive = false,
                logRecentlyUpdated = true
            )
        )
        assertFalse(
            com.example.service.BotServiceController.shouldPreserveRunningNodeOnTimeout(
                runtimeAlive = false,
                logRecentlyUpdated = false
            )
        )

        var loggedError = false
        var threwCancellation = false
        try {
            kotlinx.coroutines.runBlocking {
                com.example.service.AutoSetupPipeline.retryStep<Unit>(
                    stepName = "cancel test",
                    onTerminalLine = { loggedError = true },
                    onLog = { _, _, _ -> loggedError = true }
                ) {
                    throw kotlinx.coroutines.CancellationException("StandaloneCoroutine was cancelled")
                }
            }
        } catch (_: kotlinx.coroutines.CancellationException) {
            threwCancellation = true
        }
        assertTrue(threwCancellation)
        assertFalse(loggedError)
    }
}



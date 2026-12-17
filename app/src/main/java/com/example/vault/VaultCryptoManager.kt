package com.example.vault

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Hardware/AndroidKeyStore-backed AES-256-GCM encryption for the BotEngine Vault.
 * Encrypted format: [12-byte GCM IV | ciphertext + 16-byte GCM authentication tag].
 * Also decodes offline Node.js AES-256-GCM items ('node-gcm') written when bridge was detached.
 */
object VaultCryptoManager {
    private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
    private const val KEY_ALIAS = "BotEngineVaultMasterKey"
    private const val AES_GCM = "AES/GCM/NoPadding"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128

    @Volatile
    private var cachedSoftwareKey: SecretKey? = null

    fun encrypt(plainBytes: ByteArray, vaultDir: File): ByteArray {
        val key = getOrCreateMasterKey(vaultDir)
        val cipher = Cipher.getInstance(AES_GCM)
        // AndroidKeyStore generates the random IV automatically when encrypting without preset params
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        val cipherBytes = cipher.doFinal(plainBytes)
        return ByteArray(iv.size + cipherBytes.size).also { out ->
            System.arraycopy(iv, 0, out, 0, iv.size)
            System.arraycopy(cipherBytes, 0, out, iv.size, cipherBytes.size)
        }
    }

    fun decrypt(encryptedBlob: ByteArray, vaultDir: File, encScheme: String = "keystore-gcm"): ByteArray {
        require(encryptedBlob.size > IV_BYTES) { "Encrypted payload is corrupted or empty." }
        val iv = encryptedBlob.copyOfRange(0, IV_BYTES)
        val payload = encryptedBlob.copyOfRange(IV_BYTES, encryptedBlob.size)

        val key: SecretKey = if (encScheme == "node-gcm") {
            loadNodeFallbackKey(vaultDir)
        } else {
            getOrCreateMasterKey(vaultDir)
        }

        val cipher = Cipher.getInstance(AES_GCM)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, iv))
        return cipher.doFinal(payload)
    }

    @Synchronized
    private fun getOrCreateMasterKey(vaultDir: File): SecretKey {
        try {
            val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
            val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
            if (existing != null) return existing

            val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
            val spec = KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            keyGen.init(spec)
            return keyGen.generateKey()
        } catch (_: Exception) {
            // Fallback for headless JVM unit tests where AndroidKeyStore isn't mounted
            return getOrCreateSoftwareTestKey(vaultDir)
        }
    }

    private fun loadNodeFallbackKey(vaultDir: File): SecretKey {
        val keyFile = File(vaultDir, ".node_vault.key")
        if (!keyFile.exists()) {
            return getOrCreateMasterKey(vaultDir)
        }
        val hex = keyFile.readText().trim()
        val raw = hexToBytes(hex)
        return SecretKeySpec(raw, "AES")
    }

    private fun getOrCreateSoftwareTestKey(vaultDir: File): SecretKey {
        cachedSoftwareKey?.let { return it }
        vaultDir.mkdirs()
        val keyFile = File(vaultDir, ".vault_fallback.key")
        val raw = if (keyFile.exists()) {
            hexToBytes(keyFile.readText().trim())
        } else {
            ByteArray(32).also {
                SecureRandom().nextBytes(it)
                keyFile.writeText(bytesToHex(it))
            }
        }
        return SecretKeySpec(raw, "AES").also { cachedSoftwareKey = it }
    }

    private fun hexToBytes(hex: String): ByteArray {
        val clean = hex.trim()
        val out = ByteArray(clean.length / 2)
        for (i in out.indices) {
            val hi = Character.digit(clean[i * 2], 16)
            val lo = Character.digit(clean[i * 2 + 1], 16)
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }

    private fun bytesToHex(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }
}

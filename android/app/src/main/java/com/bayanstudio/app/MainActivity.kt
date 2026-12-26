package com.bayanstudio.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.work.*
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import java.util.Locale

class MainActivity : ComponentActivity(), TextToSpeech.OnInitListener {
    private var tts: TextToSpeech? = null
    private var sharedUris = mutableStateListOf<Uri>()

    private val pickDocuments = registerForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        sharedUris.addAll(uris.take(30))
        enqueueBatchSync(uris.take(30))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        handleIncomingShare(intent)

        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    BayanAndroidHome(
                        queuedCount = sharedUris.size,
                        hasFirebaseConfig = FirebaseApp.getApps(this).isNotEmpty(),
                        hasApiConfig = BuildConfig.API_BASE_URL.isNotBlank(),
                        onPickFiles = { pickDocuments.launch(arrayOf("*/*")) },
                        onSpeakArabicSample = {
                            tts?.language = Locale("ar", "SA")
                            tts?.speak("مرحباً بك في بيان ستوديو", TextToSpeech.QUEUE_FLUSH, null, "bayan_ar")
                        },
                        onSpeakEnglishSample = {
                            tts?.language = Locale.US
                            tts?.speak("Welcome to Bayan Studio", TextToSpeech.QUEUE_FLUSH, null, "bayan_en")
                        }
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingShare(intent)
    }

    private fun handleIncomingShare(intent: Intent?) {
        when (intent?.action) {
            Intent.ACTION_SEND -> {
                val uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                if (uri != null) {
                    sharedUris.add(uri)
                    enqueueBatchSync(listOf(uri))
                }
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                if (!uris.isNullOrEmpty()) {
                    val limited = uris.take(30)
                    sharedUris.addAll(limited)
                    enqueueBatchSync(limited)
                }
            }
        }
    }

    private fun enqueueBatchSync(uris: List<Uri>) {
        if (uris.isEmpty()) return
        if (BuildConfig.API_BASE_URL.isBlank()) {
            Toast.makeText(this, "Set the API_BASE_URL before uploading files.", Toast.LENGTH_LONG).show()
            return
        }
        if (FirebaseApp.getApps(this).isEmpty()) {
            Toast.makeText(this, "Add the Android Firebase configuration before uploading files.", Toast.LENGTH_LONG).show()
            return
        }
        val uid = FirebaseAuth.getInstance().currentUser?.uid
        if (uid == null) {
            Toast.makeText(this, "Sign-in is required before uploading files.", Toast.LENGTH_LONG).show()
            return
        }
        val data = workDataOf(
            "uid" to uid,
            "uris" to uris.map { it.toString() }.toTypedArray()
        )
        val request = OneTimeWorkRequestBuilder<BatchUploadWorker>()
            .setInputData(data)
            .setConstraints(
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            )
            .build()
        WorkManager.getInstance(this).enqueue(request)
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale.US
        }
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }
}

@Composable
private fun BayanAndroidHome(
    queuedCount: Int,
    hasFirebaseConfig: Boolean,
    hasApiConfig: Boolean,
    onPickFiles: () -> Unit,
    onSpeakArabicSample: () -> Unit,
    onSpeakEnglishSample: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text("Bayan Studio — Android 12+", style = MaterialTheme.typography.headlineSmall)
        Text("Firebase Android config: ${if (hasFirebaseConfig) "present" else "missing"}")
        Text("Backend URL: ${if (hasApiConfig) "configured" else "missing"}")
        Text("Queued files: $queuedCount")
        Button(onClick = onPickFiles) { Text("Select Files (up to 30)") }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(onClick = onSpeakArabicSample) { Text("Test AR TTS") }
            OutlinedButton(onClick = onSpeakEnglishSample) { Text("Test EN TTS") }
        }
    }
}

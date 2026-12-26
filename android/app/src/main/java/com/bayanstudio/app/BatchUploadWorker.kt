package com.bayanstudio.app

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.tasks.await
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import android.net.Uri
import java.util.concurrent.TimeUnit

class BatchUploadWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()

    override suspend fun doWork(): Result {
        val uriStrings = inputData.getStringArray("uris") ?: return Result.success()
        val user = FirebaseAuth.getInstance().currentUser ?: return Result.retry()
        val idToken = try {
            user.getIdToken(false).await().token
        } catch (_: Exception) {
            return Result.retry()
        } ?: return Result.retry()

        val bodyBuilder = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("operation", "index")

        val resolver = applicationContext.contentResolver
        for (raw in uriStrings.take(30)) {
            val uri = Uri.parse(raw)
            val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: continue
            val mime = resolver.getType(uri) ?: "application/octet-stream"
            val name = uri.lastPathSegment ?: "upload.bin"
            bodyBuilder.addFormDataPart(
                "files",
                name,
                bytes.toRequestBody(mime.toMediaTypeOrNull())
            )
        }

        val request = Request.Builder()
            .url("${BuildConfig.API_BASE_URL}/api/files/upload")
            .header("Authorization", "Bearer $idToken")
            .post(bodyBuilder.build())
            .build()

        return try {
            client.newCall(request).execute().use { resp ->
                if (resp.isSuccessful) Result.success() else Result.retry()
            }
        } catch (_: Exception) {
            Result.retry()
        }
    }
}

package com.nia.videotrimmer

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

@OptIn(UnstableApi::class)
class NiaVideoTrimmerModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("NiaVideoTrimmer")

    AsyncFunction("trimVideo") { sourceUri: String, startMs: Double, endMs: Double, promise: Promise ->
      val start = startMs.toLong().coerceAtLeast(0L)
      val end = endMs.toLong()
      if (end <= start) {
        promise.reject("ERR_INVALID_RANGE", "End time must be greater than start time.", null)
        return@AsyncFunction
      }

      val parsedUri =
        if (
          sourceUri.startsWith("content://") ||
          sourceUri.startsWith("file://") ||
          sourceUri.startsWith("http://") ||
          sourceUri.startsWith("https://")
        ) {
          Uri.parse(sourceUri)
        } else {
          Uri.fromFile(File(sourceUri))
        }

      val outputDir = File(context.cacheDir, "NiaTrimmedVideos").apply { mkdirs() }
      val outputFile = File(outputDir, "trim_${System.currentTimeMillis()}.mp4")
      val settled = AtomicBoolean(false)

      Handler(Looper.getMainLooper()).post {
        try {
          val mediaItem = MediaItem.Builder()
            .setUri(parsedUri)
            .setClippingConfiguration(
              MediaItem.ClippingConfiguration.Builder()
                .setStartPositionMs(start)
                .setEndPositionMs(end)
                .build()
            )
            .build()

          val editedMediaItem = EditedMediaItem.Builder(mediaItem).build()

          val transformer = Transformer.Builder(context)
            .addListener(object : Transformer.Listener {
              override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                if (settled.compareAndSet(false, true)) {
                  promise.resolve(Uri.fromFile(outputFile).toString())
                }
              }

              override fun onError(
                composition: Composition,
                exportResult: ExportResult,
                exportException: ExportException
              ) {
                if (outputFile.exists()) {
                  outputFile.delete()
                }
                if (settled.compareAndSet(false, true)) {
                  promise.reject(
                    CodedException(
                      "ERR_TRIM_FAILED",
                      exportException.message ?: "Failed to trim video.",
                      exportException
                    )
                  )
                }
              }
            })
            .build()

          transformer.start(editedMediaItem, outputFile.absolutePath)
        } catch (ex: Exception) {
          if (outputFile.exists()) {
            outputFile.delete()
          }
          if (settled.compareAndSet(false, true)) {
            promise.reject(
              CodedException("ERR_TRIM_FAILED", ex.message ?: "Failed to start video trim.", ex)
            )
          }
        }
      }
    }
  }
}

import ExpoModulesCore
import AVFoundation
import CoreMedia

public class NiaVideoTrimmerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NiaVideoTrimmer")

    AsyncFunction("trimVideo") { (sourceUri: String, startMs: Double, endMs: Double, promise: Promise) in
      if endMs <= startMs {
        promise.reject("ERR_INVALID_RANGE", "End time must be greater than start time.")
        return
      }

      let resolvedUrl: URL? = sourceUri.hasPrefix("file://")
        ? URL(string: sourceUri)
        : URL(fileURLWithPath: sourceUri)

      guard let inputUrl = resolvedUrl else {
        promise.reject("ERR_INVALID_URI", "Invalid source video URI.")
        return
      }

      let asset = AVURLAsset(url: inputUrl)

      let chosenPreset: String
      if let passthrough = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough),
         passthrough.supportedFileTypes.contains(.mp4) {
        chosenPreset = AVAssetExportPresetPassthrough
      } else {
        chosenPreset = AVAssetExportPresetHighestQuality
      }

      guard let exportSession = AVAssetExportSession(asset: asset, presetName: chosenPreset) else {
        promise.reject("ERR_EXPORT_INIT", "Could not initialize AVAssetExportSession.")
        return
      }

      let outputUrl = FileManager.default.temporaryDirectory
        .appendingPathComponent("nia_trim_\(Int(Date().timeIntervalSince1970 * 1000)).mp4")

      try? FileManager.default.removeItem(at: outputUrl)

      exportSession.outputURL = outputUrl
      exportSession.outputFileType = .mp4
      exportSession.shouldOptimizeForNetworkUse = true

      let startTime = CMTime(value: Int64(max(0, startMs)), timescale: 1000)
      let durationTime = CMTime(value: Int64(endMs - max(0, startMs)), timescale: 1000)
      exportSession.timeRange = CMTimeRange(start: startTime, duration: durationTime)

      exportSession.exportAsynchronously {
        switch exportSession.status {
        case .completed:
          promise.resolve(outputUrl.absoluteString)
        case .failed:
          try? FileManager.default.removeItem(at: outputUrl)
          promise.reject(
            "ERR_TRIM_FAILED",
            exportSession.error?.localizedDescription ?? "Failed to trim video."
          )
        case .cancelled:
          try? FileManager.default.removeItem(at: outputUrl)
          promise.reject("ERR_TRIM_CANCELLED", "Video trim was cancelled.")
        default:
          try? FileManager.default.removeItem(at: outputUrl)
          promise.reject("ERR_TRIM_FAILED", "Unexpected export state.")
        }
      }
    }
  }
}

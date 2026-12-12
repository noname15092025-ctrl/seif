import Foundation
import Capacitor
import Speech
import AVFoundation

/// Голосовой ввод через системное распознавание речи iPhone.
/// Распознавание внутри WebView после первой записи перестаёт присылать текст, поэтому здесь на каждую запись
/// создаются новые движок, запрос и задача, а по окончании звук полностью освобождается.
/// События: "partial" { id, text, final } и "end" { id, error }. id — номер записи: ответы от прошлой записи отбрасываются.
/// Звук и текст нигде не сохраняются.
@objc(ShutSpeechPlugin)
public class ShutSpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShutSpeechPlugin"
    public let jsName = "ShutSpeech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var current = 0 // 0 — записи нет

    @objc func start(_ call: CAPPluginCall) {
        let id = call.getInt("id") ?? 1
        let lang = call.getString("lang") ?? "ru-RU"
        DispatchQueue.main.async {
            self.teardown()
            self.current = id
            SFSpeechRecognizer.requestAuthorization { status in
                guard status == .authorized else {
                    DispatchQueue.main.async { self.deny(call, id) }
                    return
                }
                AVAudioSession.sharedInstance().requestRecordPermission { ok in
                    DispatchQueue.main.async {
                        guard ok else { self.deny(call, id); return }
                        guard self.current == id else { call.reject("cancelled", "cancel"); return }
                        self.begin(call, id, lang)
                    }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // остановка старой записи не должна гасить уже начатую новую
            if let id = call.getInt("id"), id != self.current { call.resolve(); return }
            self.teardown()
            call.resolve()
        }
    }

    private func deny(_ call: CAPPluginCall, _ id: Int) {
        if current == id { current = 0 }
        call.reject("not allowed", "denied")
    }

    private func begin(_ call: CAPPluginCall, _ id: Int, _ lang: String) {
        guard let rec = SFSpeechRecognizer(locale: Locale(identifier: lang)), rec.isAvailable else {
            current = 0
            call.reject("recognizer unavailable", "unavailable"); return
        }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let eng = AVAudioEngine()
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            engine = eng; request = req; recognizer = rec

            let input = eng.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else {
                teardown(); call.reject("no audio input", "audio"); return
            }
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
            eng.prepare()
            try eng.start()

            task = rec.recognitionTask(with: req) { [weak self] result, error in
                let text = result?.bestTranscription.formattedString ?? ""
                let isFinal = result?.isFinal ?? false
                let failure = error?.localizedDescription
                DispatchQueue.main.async {
                    guard let self = self, self.current == id else { return }
                    if !text.isEmpty { self.notifyListeners("partial", data: ["id": id, "text": text, "final": isFinal]) }
                    if isFinal || failure != nil {
                        self.teardown()
                        self.notifyListeners("end", data: ["id": id, "error": failure ?? ""])
                    }
                }
            }
            call.resolve()
        } catch {
            teardown()
            call.reject("audio error: \(error.localizedDescription)", "audio")
        }
    }

    /// Полностью закрывает запись и отдаёт микрофон системе. Повторный вызов безопасен.
    private func teardown() {
        current = 0
        guard engine != nil || task != nil || request != nil else { return }
        if let eng = engine {
            eng.inputNode.removeTap(onBus: 0)
            eng.stop()
        }
        request?.endAudio()
        task?.cancel()
        engine = nil; request = nil; task = nil; recognizer = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

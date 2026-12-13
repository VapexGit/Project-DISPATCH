import { type ProgressInfo, env, pipeline } from "@huggingface/transformers";
import ortModule from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import { SpeechRecognizer } from "./speech-recognizer";
import type { TranscriberReply, TranscriberRequest } from "./transcriber";
import { TranscriptionQueue } from "./transcription-queue";

const model = "onnx-community/whisper-large-v3-turbo";

const onnx = env.backends.onnx;
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: ortModule, wasm: ortWasm };

function reply(message: TranscriberReply): void {
  self.postMessage(message);
}

function reportProgress(info: ProgressInfo): void {
  if (info.status === "progress_total") reply({ type: "loading", progress: info.progress });
}

const speech = new SpeechRecognizer(() =>
  pipeline("automatic-speech-recognition", model, {
    device: "webgpu",
    dtype: { encoder_model: "fp16", decoder_model_merged: "q4" },
    progress_callback: reportProgress,
  }),
);

async function transcribe({ id, audio }: TranscriberRequest): Promise<void> {
  try {
    const text = await speech.transcribe(audio, (partial) => reply({ type: "partial", id, text: partial }));
    reply(text === null ? { type: "cancelled", id } : { type: "result", id, text });
  } catch (cause) {
    reply({ type: "error", id, message: cause instanceof Error ? cause.message : String(cause) });
  }
}

const queue = new TranscriptionQueue<TranscriberRequest>({
  run: transcribe,
  drop: ({ id }) => reply({ type: "cancelled", id }),
  interrupt: () => speech.interrupt(),
});

speech.ready().catch((error: unknown) => console.warn("Speech model warmup failed", error));

self.onmessage = (event: MessageEvent<TranscriberRequest>) => queue.add(event.data);

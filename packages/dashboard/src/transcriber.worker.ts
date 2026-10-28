import { type AutomaticSpeechRecognitionPipeline, type ProgressInfo, env, pipeline } from "@huggingface/transformers";
import ortModule from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { TranscriberReply, TranscriberRequest } from "./transcriber";

const model = "onnx-community/whisper-large-v3-turbo";

const onnx = env.backends.onnx;
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: ortModule, wasm: ortWasm };

let recognizer: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function reply(message: TranscriberReply): void {
  self.postMessage(message);
}

function reportProgress(info: ProgressInfo): void {
  if (info.status === "progress_total") reply({ type: "loading", progress: info.progress });
}

function loadRecognizer(): Promise<AutomaticSpeechRecognitionPipeline> {
  recognizer ??= pipeline("automatic-speech-recognition", model, {
    device: "webgpu",
    dtype: { encoder_model: "fp16", decoder_model_merged: "q4" },
    progress_callback: reportProgress,
  });
  return recognizer;
}

async function transcribe({ id, audio }: TranscriberRequest): Promise<void> {
  try {
    const recognize = await loadRecognizer();
    const output = await recognize(audio, { language: "english", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
    reply({ type: "result", id, text: output.text.trim() });
  } catch (cause) {
    recognizer = null;
    reply({ type: "error", id, message: cause instanceof Error ? cause.message : String(cause) });
  }
}

loadRecognizer().catch(() => {
  recognizer = null;
});

let queue = Promise.resolve();

self.onmessage = (event: MessageEvent<TranscriberRequest>) => {
  queue = queue.then(() => transcribe(event.data));
};

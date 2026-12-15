import { type IncomingMessage, type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { SpeechServiceError } from "../domain/errors.js";
import { WhisperLocal } from "./whisper-local.js";

interface Received {
  readonly path: string | undefined;
  readonly contentType: string | undefined;
  readonly body: string;
}

let server: Server | null = null;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks).toString("latin1");
}

async function whisperServer(status: number, reply: string, received: Received[] = []): Promise<string> {
  server = createServer((request, response) => {
    void readBody(request).then((body) => {
      received.push({ path: request.url, contentType: request.headers["content-type"], body });
      response.writeHead(status, { "content-type": "application/json" }).end(reply);
    });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

describe("WhisperLocal", () => {
  it("uploads the recording as an OpenAI-style multipart file and returns the trimmed text", async () => {
    const received: Received[] = [];
    const url = await whisperServer(200, JSON.stringify({ text: " hello there " }), received);

    const text = await new WhisperLocal(url).transcribe(new TextEncoder().encode("RIFFwave"));

    expect(text).toBe("hello there");
    expect(received[0]?.path).toBe("/v1/audio/transcriptions");
    expect(received[0]?.contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(received[0]?.body).toContain('name="file"; filename="dictation.wav"');
    expect(received[0]?.body).toContain("RIFFwave");
    expect(received[0]?.body).toContain('name="model"');
  });

  it("says how to start Whisper Local when nothing is listening", async () => {
    const url = await whisperServer(200, "{}");
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = null;

    const failure = new WhisperLocal(url).transcribe(new Uint8Array(4));

    await expect(failure).rejects.toBeInstanceOf(SpeechServiceError);
    await expect(failure).rejects.toThrow("whisper-local --serve");
  });

  it("reports a failed transcription with Whisper Local's own message", async () => {
    const url = await whisperServer(400, JSON.stringify({ error: { message: "Could not decode audio" } }));

    await expect(new WhisperLocal(url).transcribe(new Uint8Array(4))).rejects.toThrow("Could not decode audio");
  });
});

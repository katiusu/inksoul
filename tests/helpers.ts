import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatClient, ChatMessage } from "../src/model/client.js";

export function makeTempDir(prefix = "inksoul-test-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeTempDir(path: string): void {
  rmSync(path, { recursive: true, force: true });
}

export function fence(code: string, language = "js"): string {
  return "\u0060\u0060\u0060" + language + "\n" + code + "\n\u0060\u0060\u0060";
}

export class ScriptedClient implements ChatClient {
  readonly calls: ChatMessage[][] = [];
  private readonly replies: string[];

  constructor(replies: string[]) {
    this.replies = [...replies];
  }

  async complete(messages: ChatMessage[]): Promise<string> {
    this.calls.push(messages.map((message) => ({ ...message })));
    const reply = this.replies.shift();
    if (reply === undefined) throw new Error("ScriptedClient has no scripted reply left");
    return reply;
  }
}

export interface MockServer {
  url: string;
  close: () => Promise<void>;
}

export type MockHandler = (request: IncomingMessage, body: string, response: ServerResponse) => void;

export async function startMockServer(handler: MockHandler): Promise<MockServer> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => handler(request, Buffer.concat(chunks).toString("utf8"), response));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    url: "http://127.0.0.1:" + String(address.port),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

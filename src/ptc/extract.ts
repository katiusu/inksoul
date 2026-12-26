const CODE_FENCE = /```[ \t]*(?:js|javascript)\b[^\r\n]*\r?\n([\s\S]*?)```/i;

export function extractJsProgram(text: string): string | null {
  const match = CODE_FENCE.exec(text);
  return match ? match[1] : null;
}

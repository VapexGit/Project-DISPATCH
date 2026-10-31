export class PhraseLog {
  private readonly phrases: string[] = [];

  reveal(index: number, text: string): boolean {
    if (text.length < (this.phrases[index]?.length ?? 0)) return false;
    this.phrases[index] = text;
    return true;
  }

  settle(index: number, text: string): void {
    this.phrases[index] = text;
  }

  text(): string {
    return this.phrases.filter(Boolean).join(" ");
  }
}

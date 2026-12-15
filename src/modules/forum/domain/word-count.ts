const hasLetterOrDigit = /[\p{L}\p{N}]/u;

export function countWords(text: string) {
  return text.split(/\s+/).filter((token) => hasLetterOrDigit.test(token)).length;
}

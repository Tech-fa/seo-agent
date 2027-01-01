/** Scripts whose words are written without spaces, or with endings attached (Korean). */
const JOINED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Letters that people also type without their stroke or as two letters. */
const PLAIN_LETTERS: Record<string, string> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ı: 'i',
};

/** Accents go only from alphabets where the letter stays the same without them. */
function words(text: string): string[] {
  const plain = text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu, '$1')
    .replace(/[ßæœøłđı]/gu, (letter) => PLAIN_LETTERS[letter]!)
    .normalize('NFC');
  return plain.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** Whether a query names the brand. Spaces, hyphens, accents and capitals make no difference. */
export function createBrandMatcher(brandWords: unknown): ((query: string) => boolean) | null {
  const brands = (Array.isArray(brandWords) ? brandWords : [])
    .map((entry) => words(String(entry)).join(''))
    .filter((brand) => brand !== '');
  if (brands.length === 0) {
    return null;
  }
  return (query) => {
    const parts = words(query);
    return brands.some((brand) =>
      JOINED.test(brand)
        ? parts.join('').includes(brand)
        : parts.some((_, start) => {
            let joined = '';
            for (let i = start; i < parts.length && joined.length < brand.length; i += 1) {
              joined += parts[i];
            }
            return joined === brand;
          }),
    );
  };
}

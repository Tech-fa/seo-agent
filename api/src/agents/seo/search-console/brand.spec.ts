import { createBrandMatcher } from './brand';

describe('createBrandMatcher', () => {
  const isBrand = createBrandMatcher(['Acme Roofing', 'Café Zoë', "Joe's", '楽天', ' ', '-'])!;

  it.each([
    'acme roofing', 'ACME-Roofing reviews', 'acmeroofing', 'is acme roofing good', 'cafe zoe menu', 'CAFÉ ZOË',
    'joes ottawa', "joe's", 'joe’s hours', '楽天市場',
  ])('knows %s', (query) => expect(isBrand(query)).toBe(true));

  it.each(['roofing', 'acme', 'acme best roofing', 'acmeroofings', 'macme roofing', 'cafe', 'joe', '', '天'])(
    'leaves out %s',
    (query) => expect(isBrand(query)).toBe(false),
  );

  it('finds one word written as two, and possessives', () => {
    const matcher = createBrandMatcher(['techfa'])!;
    expect(matcher('tech fa')).toBe(true);
    expect(matcher("techfa's site")).toBe(true);
  });

  it.each([
    ['삼성', '삼성전자'], ['스타벅스', '스타벅스에서'], ['ລາວ', 'ຮ້ານລາວ'], ['Strauß', 'strauss'], ['Møller', 'moller'],
    ['IŞIK', 'ışık'], ['acme', 'ａｃｍｅ'], ['ไทย', 'ร้านไทย'], ['Ærø', 'aero'], ['हिंदी', 'हिंदी समाचार'], ['Αθήνα', 'αθηνα'],
  ])('%s is in %s', (brand, query) => expect(createBrandMatcher([brand])!(query)).toBe(true));

  it.each([['कि', 'का'], ['น้ำ', 'นำ'], ['ハハ', 'パパ']])('%s is not in %s', (brand, query) =>
    expect(createBrandMatcher([brand])!(query)).toBe(false),
  );

  it.each([undefined, null, 'acme', [], ['', '!']])('is null for %j', (words) => {
    expect(createBrandMatcher(words)).toBeNull();
  });
});

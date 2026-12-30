import {
  nameWords,
  addressesInText,
  phoneDigits,
  phonesInText,
  sameAddress,
  sameName,
  samePhone,
} from './normalize';

describe('phone numbers', () => {
  it.each([
    ['(613) 555-0100', '+1 613-555-0100'],
    ['613.555.0100', '6135550100'],
    ['tel:+16135550100', '613 555 0100 ext. 12'],
    ['613-555-0100 x12', '613-555-0100 poste 4'],
    ['+16135550100;ext=5', '(613)555-0100'],
    ['555-0100', '613-555-0100'],
    ['1-800-FLOWERS', '+1 800 356 9377'],
    ['020 7946 0000', '+44 (0)20 7946 0000'],
    ['0044 20 7946 0000', '+44 20 7946 0000'],
  ])('%s is the same as %s', (a, b) => {
    expect(samePhone(a, b)).toBe(true);
    expect(samePhone(b, a)).toBe(true);
  });

  it.each([
    ['613-555-0100', '613-555-0199'],
    ['613-555-0100', '343-555-0100'],
    ['911', '911'],
    ['', '613-555-0100'],
  ])('%s is not the same as %s', (a, b) => {
    expect(samePhone(a, b)).toBe(false);
  });

  it('ignores short numbers', () => {
    expect(phoneDigits('911')).toBe('');
    expect(phoneDigits('555-0100')).toBe('5550100');
  });

  it.each([
    ['Call (613) 555-0100 today', ['(613) 555-0100']],
    ['Call (613)555-0100', ['(613)555-0100']],
    ['+1 613-555-0100 or 343.555.0101', ['+1 613-555-0100', '343.555.0101']],
    ['+33 1 23 45 67 89', ['+33 1 23 45 67 89']],
    ['Tel 613-555-0100 Fax: 613-555-0102', ['613-555-0100']],
    ['Téléc. 613-555-0102', []],
    ['Order 123456789012, 2026-12-30, 10/613-555-0100', []],
  ])('reads %s', (text, found) => {
    expect(phonesInText(text)).toEqual(found);
  });
});

describe('addresses', () => {
  const base = { street: '123 Main Street West', postal: 'K1A 0B1', locality: 'Ottawa' };

  it.each([
    [{ street: '123 Main St. W', postal: 'k1a0b1' }],
    [{ street: 'Suite 4, 123 Main St W' }],
    [{ street: '123 main st w', locality: 'Nepean', postal: 'K1A 0B1' }],
    [{ postal: 'K1A 0B1' }],
    [{ locality: 'ottawa' }],
    [{}],
  ])('matches %j', (other) => {
    expect(sameAddress(base, other)).toBe(true);
    expect(sameAddress(other, base)).toBe(true);
  });

  it.each([
    [{ street: '125 Main Street West', postal: 'K1A 0B1' }],
    [{ street: '123 Main Street West', postal: 'K2P 1L4' }],
    [{ street: '123 Oak Street West' }],
    [{ street: '123 Main Street West', locality: 'Toronto' }],
  ])('differs from %j', (other) => {
    expect(sameAddress(base, other)).toBe(false);
    expect(sameAddress(other, base)).toBe(false);
  });

  it('matches a long US postal code and French words', () => {
    expect(sameAddress({ postal: '12345-6789' }, { postal: '12345' })).toBe(true);
    expect(
      sameAddress({ street: '45, boulevard Rène-Lévesque Ouest' }, { street: '45 boul. Rene-Levesque O' }),
    ).toBe(true);
    expect(
      sameAddress({ street: '45, boulevard René-Lévesque Ouest' }, { street: '45 boul. Rene-Levesque Est' }),
    ).toBe(false);
  });

  it.each([
    ['Visit 123 Main St, Ottawa, ON K1A 0B1', [{ street: '123 Main St', postal: 'K1A 0B1' }]],
    ['45B Old Mill Road West, Springfield, IL 62701', [{ street: '45B Old Mill Road West', postal: '62701' }]],
    ['45, rue Principale, Gatineau J8X 1A1', [{ street: '45, rue Principale', postal: 'J8X 1A1' }]],
    [
      '1 King St K1A 0B1 and 2 Queen Ave K2P 1L4',
      [
        { street: '1 King St', postal: 'K1A 0B1' },
        { street: '2 Queen Ave', postal: 'K2P 1L4' },
      ],
    ],
    ['1 King St and 2 Queen Ave K2P 1L4', [{ street: '1 King St' }, { street: '2 Queen Ave', postal: 'K2P 1L4' }]],
    ['Over 20 years on the job', []],
  ])('reads %s', (text, found) => {
    expect(addressesInText(text)).toEqual(found);
  });
});

describe('names', () => {
  it.each([
    ['Acme Dental', 'ACME Dental Inc.'],
    ['Acme Dental', 'acmedental.ca'],
    ['Acme Dental', 'Acme Dental Kanata'],
    ['Smith & Sons', 'Smith and Sons Ltd'],
    ['Smith &amp; Sons', 'Smith & Sons'],
    ["Tim's Café", 'Tim’s Cafe'],
    ['مطعم', 'مطعم'],
  ])('%s matches %s', (a, b) => {
    expect(sameName(a, b)).toBe(true);
    expect(sameName(b, a)).toBe(true);
  });

  it.each([
    ['Acme Dental', 'Apex Dental'],
    ['The Co', 'Acme Dental'],
    ['مطعم', 'مقهى'],
  ])('%s does not match %s', (a, b) => {
    expect(sameName(a, b)).toBe(false);
  });
});

describe('spelling variants', () => {
  it.each([
    ['Suite 4, 123 Main St', '123 Main Street Unit 4'],
    ['12 rue Laurier Ouest', '12 rue Laurier O'],
    ['12 King Street West', '12 King St W'],
  ])('sees %s and %s as one address', (a, b) => {
    expect(sameAddress({ street: a }, { street: b })).toBe(true);
  });

  it.each([
    ['Acme Inc.', 'Acme Ltd'],
    ['Smith & Sons', 'Smith &amp; Sons'],
    ['Smith &#038; Sons', 'Smith and Sons'],
  ])('sees %s and %s as one name', (a, b) => {
    expect(sameName(a, b)).toBe(true);
  });

  it.each([
    ['The Acme Inc.', ['acme']],
    ['Smith &amp; Sons', ['smith', 'and', 'sons']],
    ['Smith &#038; Sons', ['smith', 'and', 'sons']],
  ])('compares %s by its own words', (name, words) => {
    expect(nameWords(name)).toEqual(words);
  });

  it.each(['12 rue Laurier Sud', '12, rue Laurier est', '12 Laurier Avenue East'])(
    'keeps the direction in %s',
    (street) => expect(addressesInText(`${street}, Ottawa`)).toEqual([{ street }]),
  );

  it('does not start an address in the middle of a word', () => {
    expect(addressesInText('Room B12 King St')).toEqual([]);
  });

  it('reads the trunk zero in brackets, and no part of a longer code', () => {
    expect(samePhone('+44 (0)20 7946 0999', '+44 20 7946 0999')).toBe(true);
    expect(phonesInText('Order 613-555-0100-22 or 613-555-0100/7')).toEqual([]);
  });
});

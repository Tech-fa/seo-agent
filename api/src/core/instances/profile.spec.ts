import {
  applyDiscoveryProfileWrite,
  applyUserProfilePatch,
} from './profile';

describe('instance profile (AC-4, FR-INS-05)', () => {
  it('keeps manual values and stores discovery as suggestion', () => {
    let profile = applyUserProfilePatch({}, { siteUrl: 'https://mine.example' });
    expect(profile.siteUrl.value).toBe('https://mine.example');
    expect(profile.siteUrl.manual).toBe(true);

    profile = applyDiscoveryProfileWrite(profile, {
      siteUrl: 'https://discovered.example',
      title: 'Discovered title',
    });

    expect(profile.siteUrl.value).toBe('https://mine.example');
    expect(profile.siteUrl.suggestion).toBe('https://discovered.example');
    expect(profile.title.value).toBe('Discovered title');
    expect(profile.title.manual).toBeFalsy();
  });
});
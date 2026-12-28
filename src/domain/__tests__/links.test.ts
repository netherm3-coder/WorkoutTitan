import { webAddress } from '../links';

describe('webAddress', () => {
  it.each([
    ['https://youtu.be/abc?t=1&x=2', 'https://youtu.be/abc?t=1&x=2'],
    ['  http://example.org  ', 'http://example.org'],
    ['youtu.be/abc', 'https://youtu.be/abc'],
    ['HTTPS://Example.org/a#b', 'HTTPS://Example.org/a#b'],
  ])('takes "%s"', (typed, link) => {
    expect(webAddress(typed)).toBe(link);
  });

  it.each(['', '  ', 'my best set', 'ftp://example.org/file', 'javascript:alert(1)', 'https://localhost/x', 'file:///sdcard/a.mp4', 'https://youtu.be/a b'])(
    'does not take "%s"',
    (typed) => {
      expect(webAddress(typed)).toBeNull();
    },
  );
});

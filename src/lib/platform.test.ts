import { describe, expect, it } from 'vitest';
import { dataAtRisk, platformInfo } from './platform';

const no = () => false;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';

describe('platform', () => {
  it('detects iPhone, iPadOS (reports as Mac) and installed apps', () => {
    expect(platformInfo({ userAgent: IPHONE, maxTouchPoints: 5 }, no)).toEqual({ ios: true, standalone: false });
    expect(platformInfo({ userAgent: IPAD, maxTouchPoints: 5 }, no).ios).toBe(true);
    expect(platformInfo({ userAgent: IPAD, maxTouchPoints: 0 }, no).ios).toBe(false); // a real Mac
    expect(platformInfo({ userAgent: ANDROID, maxTouchPoints: 5 }, no).ios).toBe(false);
    expect(platformInfo({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true }, no).standalone).toBe(true);
    expect(platformInfo({ userAgent: ANDROID, maxTouchPoints: 5 }, () => true).standalone).toBe(true);
  });

  it('flags local-only data in iOS Safari tabs as at risk', () => {
    expect(dataAtRisk({ ios: true, standalone: false }, false)).toBe(true);
    expect(dataAtRisk({ ios: true, standalone: true }, false)).toBe(false);
    expect(dataAtRisk({ ios: true, standalone: false }, true)).toBe(false);
    expect(dataAtRisk({ ios: false, standalone: false }, false)).toBe(false);
  });
});

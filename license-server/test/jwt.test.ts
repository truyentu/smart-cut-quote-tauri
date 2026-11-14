import { describe, it, expect } from 'vitest';
import { signLease, verifyLease } from '../src/lib/jwt';

const PUB_B64 = '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=';
const PRIV_B64 = 'MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g';
const PAYLOAD = { sub: 'KEY-1', fp: 'abc', iat: 100, exp: 200, plan: 'subscription_1y' };
const EXPECTED_TOKEN =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJLRVktMSIsImZwIjoiYWJjIiwiaWF0IjoxMDAsImV4cCI6MjAwLCJwbGFuIjoic3Vic2NyaXB0aW9uXzF5In0.fbzzG8-u3yJSuNw1ZYnsIS3LgUnMIHmFDZnMqVG4b_PbyPYffMoohoZQuaw62vPA4hzc9cWT-Xe_T_dbQF6CBw';

describe('jwt', () => {
  it('signs a deterministic JWT vector and verifies it', async () => {
    await expect(signLease(PAYLOAD, PRIV_B64)).resolves.toBe(EXPECTED_TOKEN);
    await expect(verifyLease(EXPECTED_TOKEN, PUB_B64)).resolves.toEqual(PAYLOAD);
  });

  it('verifies unpadded base64url segments with strict base64 decoding', async () => {
    const originalAtob = globalThis.atob;
    globalThis.atob = ((input: string) => {
      if (input.length % 4 !== 0) {
        throw new Error('strict base64 decoder requires explicit padding');
      }
      return originalAtob(input);
    }) as typeof atob;

    try {
      await expect(verifyLease(EXPECTED_TOKEN, PUB_B64)).resolves.toEqual(PAYLOAD);
    } finally {
      globalThis.atob = originalAtob;
    }
  });
});

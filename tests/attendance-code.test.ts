import test from 'node:test';
import assert from 'node:assert/strict';
import { rotatingAttendanceCode } from '../apps/api/src/modules/attendance-code.js';
void test('Código temporal: vetores SHA-256 do RFC 6238, seis dígitos e período de 60 segundos', () => {
  const secret = Buffer.from('12345678901234567890123456789012').toString('hex');
  // Mesmo contador dos vetores de 30 segundos, com o tempo duplicado para nossa janela de 60 s.
  for (const [time, expected] of [
    [59, '119246'],
    [1111111109, '084774'],
    [1111111111, '062674'],
    [1234567890, '819424'],
    [2000000000, '698825'],
    [20000000000, '737706'],
  ] as const) {
    const code = rotatingAttendanceCode(secret, new Date(0), time * 2000)!;
    assert.equal(code.code, expected);
    assert.match(code.code, /^\d{6}$/);
    assert.ok(code.validFrom <= time * 2000 && code.expiresAt > time * 2000);
    assert.equal(code.expiresAt - code.validFrom, 60000);
  }
  assert.equal(rotatingAttendanceCode(secret, new Date(1000), 999), null);
});

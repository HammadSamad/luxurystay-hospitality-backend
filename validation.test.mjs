import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { overlaps, isHardUnavailable, annotateRoomAvailability } from './Utils/roomAvailability.mjs';

const otpHash = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');
const createOtp = () => String(crypto.randomInt(100000, 1000000));

describe('OTP helpers', () => {
  it('generates 6-digit OTP', () => {
    const otp = createOtp();
    assert.match(otp, /^\d{6}$/);
  });

  it('produces consistent SHA-256 hash', () => {
    const otp = '123456';
    const hash = otpHash(otp);
    assert.equal(hash, otpHash(otp));
    assert.equal(hash.length, 64);
  });

  it('produces different hashes for different OTPs', () => {
    assert.notEqual(otpHash('111111'), otpHash('222222'));
  });
});

describe('Register validation', () => {
  function validateRegister({ username, email, password, phone, role }) {
    const errors = [];
    if (!username || !email || !password || !phone) errors.push('Username, email, password, and phone are required.');
    if (role && role !== 'guest') errors.push('Public registration can only create guest accounts.');
    if (password && password.length < 8) errors.push('Password must contain at least 8 characters.');
    return errors;
  }

  it('requires all fields', () => {
    assert.ok(validateRegister({}).includes('Username, email, password, and phone are required.'));
  });

  it('rejects non-guest role', () => {
    const errors = validateRegister({ username: 'a', email: 'a@b.com', password: 'password', phone: '123', role: 'admin' });
    assert.ok(errors.includes('Public registration can only create guest accounts.'));
  });

  it('rejects short password', () => {
    const errors = validateRegister({ username: 'a', email: 'a@b.com', password: 'short', phone: '123' });
    assert.ok(errors.includes('Password must contain at least 8 characters.'));
  });

  it('passes with valid input', () => {
    assert.equal(validateRegister({ username: 'test', email: 'test@example.com', password: 'password123', phone: '+1234567890' }).length, 0);
  });
});

describe('Login validation', () => {
  function validateLogin({ email, password }) {
    if (!email || !password) return 'Email and password are required.';
    return null;
  }

  it('requires email and password', () => {
    assert.equal(validateLogin({}), 'Email and password are required.');
  });

  it('returns null for valid input', () => {
    assert.equal(validateLogin({ email: 'a@b.com', password: 'pass' }), null);
  });
});

describe('Room parsing', () => {
  function parseRoom(body) {
    return {
      roomNumber: Number(body.roomNumber),
      roomType: body.roomType,
      roomPrice: Number(body.roomPrice),
      floor: Number(body.floor),
      roomStatus: body.roomStatus,
      maxGuests: Number(body.maxGuests) || 2,
    };
  }

  it('converts string numbers correctly', () => {
    const result = parseRoom({ roomNumber: '204', roomPrice: '350', floor: '2', maxGuests: '3' });
    assert.equal(result.roomNumber, 204);
    assert.equal(result.roomPrice, 350);
    assert.equal(result.floor, 2);
    assert.equal(result.maxGuests, 3);
  });

  it('defaults maxGuests to 2', () => {
    const result = parseRoom({ roomNumber: '101', roomPrice: '200', floor: '1', maxGuests: '' });
    assert.equal(result.maxGuests, 2);
  });
});

describe('Room availability overlap logic', () => {
  it('detects overlapping intervals', () => {
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-12', '2026-01-15'), true);
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-08', '2026-01-11'), true);
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-10', '2026-01-13'), true);
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-05', '2026-01-20'), true);
  });

  it('allows disjoint and adjacent intervals', () => {
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-13', '2026-01-15'), false);
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-07', '2026-01-10'), false);
    assert.equal(overlaps('2026-01-10', '2026-01-13', '2026-01-14', '2026-01-20'), false);
  });

  it('treats only maintenance and cleaning as hard unavailable', () => {
    assert.equal(isHardUnavailable('maintenance'), true);
    assert.equal(isHardUnavailable('cleaning'), true);
    assert.equal(isHardUnavailable('available'), false);
    assert.equal(isHardUnavailable('reserved'), false);
    assert.equal(isHardUnavailable('occupied'), false);
  });

  it('annotates rooms for the requested dates', () => {
    const rooms = [
      { _id: 'r1', roomStatus: 'available' },
      { _id: 'r2', roomStatus: 'available' },
      { _id: 'r3', roomStatus: 'maintenance' },
      { _id: 'r4', roomStatus: 'reserved' },
    ];
    const annotated = annotateRoomAvailability(rooms, ['r2']);
    assert.equal(annotated[0].available, true);
    assert.equal(annotated[1].available, false);
    assert.equal(annotated[2].available, false);
    assert.equal(annotated[3].available, true);
  });

  it('respects guest capacity when requested', () => {
    const rooms = [{ _id: 'r1', roomStatus: 'available', maxGuests: 2 }];
    assert.equal(annotateRoomAvailability(rooms, [], { numberOfGuests: 3 })[0].available, false);
    assert.equal(annotateRoomAvailability(rooms, [], { numberOfGuests: 2 })[0].available, true);
    assert.equal(annotateRoomAvailability(rooms, [], {})[0].available, true);
  });
});

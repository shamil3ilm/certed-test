import { describe, it, expect } from 'vitest'
import {
  registerSchema,
  resetPasswordSchema,
  changePasswordSchema,
  passwordAvoidsEmail,
  formatRegisterValidationError,
} from '@/lib/validation/user'

// Password policy: at least 8 characters with an uppercase
// letter, a lowercase letter, a number, and a special character, and no password
// built from the account's own email name. Breach-corpus checking is delegated
// to Supabase Auth's leaked-password protection.

describe('passwordAvoidsEmail', () => {
  it('rejects a password that contains the email local part (case-insensitive)', () => {
    expect(passwordAvoidsEmail('Aisha-2026!', 'aisha@example.com')).toBe(false)
    expect(passwordAvoidsEmail('xxAISHAxx99', 'aisha@example.com')).toBe(false)
  })

  it('allows an unrelated password', () => {
    expect(passwordAvoidsEmail('Battery-Horse9', 'aisha@example.com')).toBe(true)
  })

  it('skips very short local parts to avoid over-matching', () => {
    expect(passwordAvoidsEmail('ab-Strongpass9', 'ab@example.com')).toBe(true)
  })
})

describe('registerSchema password policy', () => {
  const base = { email: 'aisha@example.com', code: 'ABCD2345' }
  const ok = (password: string) => registerSchema.safeParse({ ...base, password }).success

  it('accepts a compliant password (8+, upper, lower, number, special)', () => {
    expect(ok('Strong-1!')).toBe(true)
    expect(ok('Abcd12!x')).toBe(true) // exactly 8
  })

  it('rejects a password under 8 characters', () => {
    expect(ok('Sev7!nx')).toBe(false) // 7 chars, otherwise compliant
  })

  it('requires each character class', () => {
    expect(ok('lowercase-1!')).toBe(false) // no uppercase
    expect(ok('UPPERCASE-1!')).toBe(false) // no lowercase
    expect(ok('NoNumbers!!')).toBe(false) // no digit
    expect(ok('NoSpecial123')).toBe(false) // no special character
  })

  it('rejects a password containing the email name even if otherwise strong', () => {
    expect(ok('Aisha-12345')).toBe(false)
  })
})

describe('formatRegisterValidationError', () => {
  it('surfaces email and setup code issues clearly', () => {
    const res = registerSchema.safeParse({ email: 'not-an-email', code: '   ', password: 'Strong-1!' })
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(formatRegisterValidationError(res.error)).toBe('Enter a valid email address. Enter your setup code.')
    }
  })

  it('requires an 8-character setup code', () => {
    const short = registerSchema.safeParse({ email: 'aisha@example.com', code: 'ABC', password: 'Strong-1!' })
    expect(short.success).toBe(false)
    if (!short.success) {
      expect(formatRegisterValidationError(short.error)).toBe('Setup code must be 8 characters.')
    }

    const long = registerSchema.safeParse({ email: 'aisha@example.com', code: 'ABCD23456', password: 'Strong-1!' })
    expect(long.success).toBe(false)
    if (!long.success) {
      expect(formatRegisterValidationError(long.error)).toBe('Setup code must be 8 characters.')
    }
  })

  it('lists all unmet password requirements instead of a generic min-8 message', () => {
    const res = registerSchema.safeParse({ email: 'aisha@example.com', code: 'ABCD2345', password: 'password' })
    expect(res.success).toBe(false)
    if (!res.success) {
      const msg = formatRegisterValidationError(res.error)
      expect(msg).toContain('Password:')
      expect(msg).toContain('add an uppercase letter')
      expect(msg).toContain('add a number')
      expect(msg).toContain('add a special character')
    }
  })

  it('surfaces the email-name password rule directly', () => {
    const res = registerSchema.safeParse({ email: 'aisha@example.com', code: 'ABCD2345', password: 'Aisha-12345!' })
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(formatRegisterValidationError(res.error)).toBe('Password must not contain your email name.')
    }
  })
})

describe('resetPasswordSchema', () => {
  it('validates password strength and confirmation without requiring current_password', () => {
    expect(resetPasswordSchema.safeParse({ password: 'Long-enough-1', confirm: 'Long-enough-1' }).success).toBe(true)
    expect(resetPasswordSchema.safeParse({ password: 'short', confirm: 'short' }).success).toBe(false)
    expect(resetPasswordSchema.safeParse({ password: 'Long-enough-1', confirm: 'nope' }).success).toBe(false)
  })
})

describe('changePasswordSchema', () => {
  it('enforces the policy and the confirm match', () => {
    expect(
      changePasswordSchema.safeParse({ password: 'short', confirm: 'short', current_password: 'current-pw' }).success,
    ).toBe(false)
    expect(
      changePasswordSchema.safeParse({ password: 'Long-enough-1', confirm: 'nope', current_password: 'current-pw' })
        .success,
    ).toBe(false)
    expect(
      changePasswordSchema.safeParse({
        password: 'Long-enough-1',
        confirm: 'Long-enough-1',
        current_password: 'current-pw',
      }).success,
    ).toBe(true)
  })
})

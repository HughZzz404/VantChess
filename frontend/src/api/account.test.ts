import { expect, it } from 'vitest'
import { passwordError, usernameError } from './account'

it('matches the registration rules for Chinese and trimmed names', () => {
  expect(usernameError(' 白方_1 ')).toBe('')
  expect(usernameError(' a ')).not.toBe('')
  expect(usernameError('bad name')).not.toBe('')
  expect(usernameError('a'.repeat(33))).not.toBe('')
})

it('checks password length in characters without trimming or ignoring confirmation', () => {
  expect(passwordError('12🎲4567')).not.toBe('')
  expect(passwordError('1234567 ')).toBe('')
  expect(passwordError('1234567 ', '1234567')).toBe('两次输入的密码不一致')
  expect(passwordError('x'.repeat(129))).not.toBe('')
})

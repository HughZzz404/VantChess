export function usernameError(value: string): string {
  return /^[\p{L}\p{N}_-]{2,32}$/u.test(value.trim())
    ? '' : '用户名需为 2 至 32 个字符，可用中英文、数字、下划线和短横线'
}

export function passwordError(value: string, confirmation?: string): string {
  const length = Array.from(value).length
  if (length < 8 || length > 128) return '密码需为 8 至 128 个字符'
  if (confirmation !== undefined && value !== confirmation) return '两次输入的密码不一致'
  return ''
}

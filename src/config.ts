export function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

export const SITE = 'https://kleja.app'
export const API = 'https://api.kleja.app'
export const LABELER = 'wss://mod.outof.coffee'

export const profileUrl = (did: string) => `${SITE}/s/${did}`

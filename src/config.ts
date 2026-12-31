export interface AppConfig {
  siteUrl: string
  apiUrl: string
  labelerUrl: string
  excludedLabel: string
}

export function env(name: string, source: NodeJS.ProcessEnv = process.env): string {
  const value = source[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    siteUrl: trimTrailingSlash(source.SITE_URL ?? 'https://kleja.app'),
    apiUrl: trimTrailingSlash(source.API_URL ?? 'https://api.kleja.app'),
    labelerUrl: trimTrailingSlash(source.LABELER_URL ?? 'wss://mod.outof.coffee'),
    excludedLabel: (source.EXCLUDED_LABEL ?? 'rotten-bean').trim(),
  }
}

export const profileUrl = (siteUrl: string, did: string) => `${siteUrl}/profile/${did}`
export const legacyProfileUrl = (siteUrl: string, did: string) => `${siteUrl}/s/${did}`

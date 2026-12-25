/**
 * Sites the recipe importer may fetch. Edit this list to add or remove sites.
 * Use bare domains; subdomains (www., m., etc.) are allowed automatically.
 */
export const ALLOWED_RECIPE_SITES: string[] = [
  'allrecipes.com',
  'bbcgoodfood.com',
  'bonappetit.com',
  'budgetbytes.com',
  'cookieandkate.com',
  'delish.com',
  'epicurious.com',
  'foodnetwork.com',
  'kingarthurbaking.com',
  'loveandlemons.com',
  'minimalistbaker.com',
  'recipetineats.com',
  'seriouseats.com',
  'simplyrecipes.com',
  'skinnytaste.com',
  'tasty.co',
]

export function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return ALLOWED_RECIPE_SITES.some((site) => host === site || host.endsWith(`.${site}`))
}

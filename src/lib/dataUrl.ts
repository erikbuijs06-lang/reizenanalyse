/**
 * Adres van een databestand in public/ (spoornet, grenzen, wegennet, …), met de versie van de app erachter.
 * Zo haalt een nieuwe versie altijd het nieuwe bestand op, en nooit een oude bewaarde kopie met dezelfde naam.
 */
export const dataUrl = (path: string) => `${import.meta.env.BASE_URL}${path}?v=${encodeURIComponent(typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev')}`

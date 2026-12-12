/** Wanneer een bron voor het laatst is geïmporteerd (los van de datum van de gegevens zelf). */
export const stampImport = (source: string) => localStorage.setItem(`mijn-reizen:import:${source}`, String(Date.now()))
export const lastImport = (source: string) => Number(localStorage.getItem(`mijn-reizen:import:${source}`)) || undefined

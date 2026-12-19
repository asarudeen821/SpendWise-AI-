/**
 * A company's link name: "Rekha Traders" → "rekha-traders", as in spendwise.app/m/rekha-traders.
 * The server makes it unique, so the final link can end in -2 and so on.
 */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

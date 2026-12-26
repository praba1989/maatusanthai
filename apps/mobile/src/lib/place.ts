/** "Village, taluk, district" on one line. A taluk often has the name of its district: a repeated name is shown once. */
export function placeText(...names: (string | null | undefined)[]): string {
  return names.filter((name, i) => name && name !== names[i - 1]).join(', ');
}

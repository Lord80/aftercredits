// English count labels shared by the journal, charts and exported recap.
export function counted(number, singular, plural = singular + 's') {
  return number + ' ' + (number === 1 ? singular : plural);
}

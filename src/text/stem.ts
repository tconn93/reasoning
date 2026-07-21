/**
 * Porter stemmer (classic 1980 algorithm), used to conflate inflected
 * variants ("network", "networks", "networking") onto one graph node.
 * Pure-function implementation with no dependencies.
 */

const step2list: Record<string, string> = {
  ational: 'ate', tional: 'tion', enci: 'ence', anci: 'ance', izer: 'ize',
  bli: 'ble', alli: 'al', entli: 'ent', eli: 'e', ousli: 'ous',
  ization: 'ize', ation: 'ate', ator: 'ate', alism: 'al', iveness: 'ive',
  fulness: 'ful', ousness: 'ous', aliti: 'al', iviti: 'ive', biliti: 'ble',
  logi: 'log',
};

const step3list: Record<string, string> = {
  icate: 'ic', ative: '', alize: 'al', iciti: 'ic', ical: 'ic', ful: '',
  ness: '',
};

const c = '[^aeiou]';
const v = '[aeiouy]';
const C = c + '[^aeiouy]*';
const V = v + '[aeiou]*';

const mgr0 = '^(' + C + ')?' + V + C; // [C]VC... is m>0
const meq1 = '^(' + C + ')?' + V + C + '(' + V + ')?$'; // [C]VC[V] is m=1
const mgr1 = '^(' + C + ')?' + V + C + V + C; // [C]VCVC... is m>1
const sV = '^(' + C + ')?' + v; // vowel in stem

export function stem(input: string): string {
  let w = input.toLowerCase();
  if (w.length < 3) return w;

  const firstch = w.charAt(0);
  if (firstch === 'y') w = firstch.toUpperCase() + w.slice(1);

  // Step 1a
  let re = /^(.+?)(ss|i)es$/;
  let re2 = /^(.+?)([^s])s$/;
  if (re.test(w)) w = w.replace(re, '$1$2');
  else if (re2.test(w)) w = w.replace(re2, '$1$2');

  // Step 1b
  re = /^(.+?)eed$/;
  re2 = /^(.+?)(ed|ing)$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    if (new RegExp(mgr0).test(fp[1]!)) w = w.slice(0, -1);
  } else if (re2.test(w)) {
    const fp = re2.exec(w)!;
    const stemPart = fp[1]!;
    if (new RegExp(sV).test(stemPart)) {
      w = stemPart;
      const re3 = /(at|bl|iz)$/;
      const re4 = new RegExp('([^aeiouylsz])\\1$');
      const re5 = new RegExp('^' + C + v + '[^aeiouwxy]$');
      if (re3.test(w)) w = w + 'e';
      else if (re4.test(w)) w = w.slice(0, -1);
      else if (re5.test(w)) w = w + 'e';
    }
  }

  // Step 1c
  re = /^(.+?)y$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    const stemPart = fp[1]!;
    if (new RegExp(sV).test(stemPart)) w = stemPart + 'i';
  }

  // Step 2
  re = /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    const stemPart = fp[1]!;
    const suffix = fp[2]!;
    if (new RegExp(mgr0).test(stemPart)) w = stemPart + step2list[suffix];
  }

  // Step 3
  re = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    const stemPart = fp[1]!;
    const suffix = fp[2]!;
    if (new RegExp(mgr0).test(stemPart)) w = stemPart + step3list[suffix];
  }

  // Step 4
  re = /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/;
  re2 = /^(.+?)(s|t)(ion)$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    const stemPart = fp[1]!;
    if (new RegExp(mgr1).test(stemPart)) w = stemPart;
  } else if (re2.test(w)) {
    const fp = re2.exec(w)!;
    const stemPart = fp[1]! + fp[2]!;
    if (new RegExp(mgr1).test(stemPart)) w = stemPart;
  }

  // Step 5
  re = /^(.+?)e$/;
  if (re.test(w)) {
    const fp = re.exec(w)!;
    const stemPart = fp[1]!;
    const re2b = new RegExp(meq1);
    const re3 = new RegExp('^' + C + v + '[^aeiouwxy]$');
    if (
      new RegExp(mgr1).test(stemPart) ||
      (re2b.test(stemPart) && !re3.test(stemPart))
    )
      w = stemPart;
  }

  re = /ll$/;
  if (re.test(w) && new RegExp(mgr1).test(w)) w = w.slice(0, -1);

  if (firstch === 'y') w = firstch.toLowerCase() + w.slice(1);
  return w;
}

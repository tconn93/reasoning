/**
 * English stopword list tuned for concept extraction. Besides classic
 * function words it removes conversational filler and generic verbs that
 * carry no conceptual weight in a knowledge graph.
 */
const WORDS = [
  // articles, conjunctions, prepositions, pronouns
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for', 'of', 'in',
  'on', 'at', 'to', 'from', 'by', 'with', 'about', 'against', 'between',
  'into', 'through', 'during', 'before', 'after', 'above', 'below', 'up',
  'down', 'out', 'off', 'over', 'under', 'again', 'further', 'then', 'once',
  'here', 'there', 'where', 'when', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'not',
  'only', 'own', 'same', 'than', 'too', 'very', 'i', 'me', 'my', 'myself',
  'we', 'our', 'ours', 'ourselves', 'you', 'your', 'yours', 'yourself',
  'yourselves', 'he', 'him', 'his', 'himself', 'she', 'her', 'hers',
  'herself', 'it', 'its', 'itself', 'they', 'them', 'their', 'theirs',
  'themselves', 'what', 'which', 'who', 'whom', 'this', 'that', 'these',
  'those', 'as', 'until', 'while', 'if', 'because', 'per', 'via', 'upon',
  'within', 'without', 'along', 'among', 'amongst', 'around', 'behind',
  'beside', 'besides', 'beyond', 'despite', 'except', 'inside', 'near',
  'outside', 'since', 'toward', 'towards', 'unless', 'unlike', 'whereas',
  'whether', 'whose', 'although', 'though', 'either', 'neither',
  // auxiliaries and generic verbs
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'having', 'do', 'does', 'did', 'doing', 'will', 'would', 'shall',
  'should', 'can', 'could', 'may', 'might', 'must', 'ought', 'need',
  'dare', 'get', 'gets', 'got', 'gotten', 'getting', 'make', 'makes',
  'made', 'making', 'go', 'goes', 'went', 'gone', 'going', 'come', 'comes',
  'came', 'coming', 'take', 'takes', 'took', 'taken', 'taking', 'put',
  'puts', 'let', 'lets', 'say', 'says', 'said', 'saying', 'tell', 'tells',
  'told', 'see', 'sees', 'saw', 'seen', 'know', 'knows', 'knew', 'known',
  'think', 'thinks', 'thought', 'want', 'wants', 'wanted', 'use', 'uses',
  'used', 'using', 'also', 'just', 'even', 'still', 'well', 'much', 'many',
  'lot', 'lots', 'quite', 'rather', 'really', 'perhaps', 'maybe', 'often',
  'sometimes', 'always', 'never', 'ever', 'already', 'yes', 'no', 'ok',
  'okay', 'etc', 'ie', 'eg', 'else', 'etcetera',
  // contractions after apostrophe stripping
  'dont', 'doesnt', 'didnt', 'wont', 'wouldnt', 'shouldnt', 'couldnt',
  'cant', 'cannot', 'isnt', 'arent', 'wasnt', 'werent', 'havent', 'hasnt',
  'hadnt', 'im', 'ive', 'ill', 'id', 'youre', 'youve', 'youll', 'youd',
  'hes', 'shes', 'theyre', 'theyve', 'theyll', 'theyd', 'weve', 'well',
  'wed', 'thats', 'whats', 'whos', 'heres', 'theres', 'lets', 'aint',
  // numbers as words and misc quantifiers
  'one', 'two', 'three', 'first', 'second', 'third', 'new', 'old', 'way',
  'ways', 'thing', 'things', 'something', 'anything', 'nothing',
  'everything', 'someone', 'anyone', 'everyone', 'nobody', 'somebody',
  'anybody', 'everybody', 'another', 'others', 'able', 'like', 'unlike',
];

export const STOPWORDS: ReadonlySet<string> = new Set(WORDS);

export function isStopword(token: string): boolean {
  return STOPWORDS.has(token);
}

interface AiAssistant {
  name: string;
  /** Sources that are this assistant, subdomains included. */
  hosts: string[];
  /** What the name of its source contains, to recognise the ones GA4 marked. */
  word: string;
}

const AI_ASSISTANTS: readonly AiAssistant[] = [
  { name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'], word: 'chatgpt' },
  { name: 'Perplexity', hosts: ['perplexity.ai'], word: 'perplexity' },
  { name: 'Gemini', hosts: ['gemini.google.com', 'bard.google.com'], word: 'gemini' },
  { name: 'Claude', hosts: ['claude.ai'], word: 'claude' },
  { name: 'Copilot', hosts: ['copilot.microsoft.com', 'copilot.cloud.microsoft', 'copilot.com'], word: 'copilot' },
  { name: 'Grok', hosts: ['grok.com'], word: 'grok' },
  { name: 'DeepSeek', hosts: ['chat.deepseek.com'], word: 'deepseek' },
  { name: 'Mistral', hosts: ['chat.mistral.ai'], word: 'mistral' },
  { name: 'Meta AI', hosts: ['meta.ai'], word: 'meta.ai' },
];

/** The medium GA4 gives to visits from an assistant that it knows. */
export const AI_ASSISTANT_MEDIUM = 'ai-assistant';

/** Finds more than the assistants, to keep the report small. `assistantFor` decides. */
export const AI_SOURCE_PATTERN = AI_ASSISTANTS.flatMap(({ hosts, word }) => [
  word,
  ...hosts.filter((host) => !host.includes(word)),
])
  .map((text) => text.replace(/\./g, '\\.'))
  .join('|');

/** The AI assistant a session came from, or null. */
export function assistantFor(source: string, medium: string): string | null {
  const host = source
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#:].*$/, '');
  const known = AI_ASSISTANTS.find(({ hosts }) =>
    hosts.some((own) => host === own || host.endsWith(`.${own}`)),
  );
  if (known) {
    return known.name;
  }
  if (medium.trim().toLowerCase() !== AI_ASSISTANT_MEDIUM) {
    // Tagged links can give the plain name. The others are also ordinary words.
    const tagged = AI_ASSISTANTS.find(({ word }) => word === host);
    return tagged && ['chatgpt', 'perplexity'].includes(tagged.word) ? tagged.name : null;
  }
  return AI_ASSISTANTS.find(({ word }) => host.includes(word))?.name ?? (host || 'Unknown');
}

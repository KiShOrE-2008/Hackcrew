/*
 * A starting task list for a hackathon, worked out from its track and problem statement with plain rules (no AI):
 * the steps every hackathon needs, extra steps for the kind of project the words point to, and one task for each
 * requirement the problem statement spells out ("must…", "should…", bullet points).
 */

export interface StarterTask {
  title: string;
  // 1 small, 2 medium, 3 large, as on the task list
  weight: number;
  // Why it is suggested, shown next to it
  reason: string;
  // When in the hackathon it is due: 0 is kickoff, 1 the submission deadline
  at: number;
}

const BASICS: StarterTask[] = [
  { title: 'Read the rules, judging criteria and submission requirements', weight: 1, reason: 'Every hackathon', at: 0.02 },
  { title: 'Agree on the idea and split the work', weight: 1, reason: 'Every hackathon', at: 0.05 },
  { title: 'Set up the repository and a shared task board', weight: 1, reason: 'Every hackathon', at: 0.08 },
  { title: 'Sketch the architecture and the main user flow', weight: 2, reason: 'Every hackathon', at: 0.12 },
  { title: 'Build the core feature end to end', weight: 3, reason: 'Every hackathon', at: 0.55 },
  { title: 'Polish the demo path and fix the worst bugs', weight: 2, reason: 'Every hackathon', at: 0.8 },
  { title: 'Record the demo video', weight: 2, reason: 'Every hackathon', at: 0.88 },
  { title: 'Make the pitch deck', weight: 2, reason: 'Every hackathon', at: 0.88 },
  { title: 'Write the project description and submit', weight: 1, reason: 'Every hackathon', at: 0.95 },
];

/** Extra steps when the track or problem statement mentions these words */
const KINDS: { words: RegExp; label: string; tasks: Omit<StarterTask, 'reason'>[] }[] = [
  {
    words: /\b(ai|ml|machine learning|llm|gpt|model|neural|nlp|computer vision|genai|generative|agent)\b/i,
    label: 'AI or machine learning',
    tasks: [
      { title: 'Pick the model or API, and check its limits and cost', weight: 1, at: 0.15 },
      { title: 'Find or prepare a dataset or test examples', weight: 2, at: 0.25 },
      { title: 'Measure the results on a few test cases', weight: 2, at: 0.7 },
    ],
  },
  {
    words: /\b(web ?app|website|dashboard|frontend|platform|portal|saas)\b/i,
    label: 'Web app',
    tasks: [
      { title: 'Design the main screens', weight: 2, at: 0.2 },
      { title: 'Deploy a live version judges can open', weight: 1, at: 0.82 },
    ],
  },
  {
    words: /\b(mobile|android|ios|app store|flutter|react native)\b/i,
    label: 'Mobile app',
    tasks: [
      { title: 'Design the main screens for phones', weight: 2, at: 0.2 },
      { title: 'Build an installable test version for the demo', weight: 2, at: 0.82 },
    ],
  },
  {
    words: /\b(blockchain|web3|smart contract|solidity|crypto|nft|defi|ethereum|wallet)\b/i,
    label: 'Blockchain',
    tasks: [
      { title: 'Write and test the smart contract', weight: 3, at: 0.45 },
      { title: 'Deploy the contract to a test network', weight: 1, at: 0.7 },
    ],
  },
  {
    words: /\b(iot|hardware|sensor|arduino|raspberry|embedded|robot|device)\b/i,
    label: 'Hardware',
    tasks: [
      { title: 'Get the hardware and parts ready', weight: 2, at: 0.1 },
      { title: 'Wire up the sensors and test them', weight: 2, at: 0.35 },
    ],
  },
  {
    words: /\b(data|analytics|visuali[sz]ation|insight|prediction|forecast)\b/i,
    label: 'Data',
    tasks: [
      { title: 'Find the data sources and clean the data', weight: 2, at: 0.25 },
      { title: 'Build the charts that tell the story', weight: 2, at: 0.65 },
    ],
  },
  {
    words: /\b(security|cyber|privacy|encryption|threat|vulnerab)/i,
    label: 'Security',
    tasks: [{ title: 'Write down the threat model and how the project handles it', weight: 1, at: 0.3 }],
  },
  {
    words: /\b(api|integration|backend|server|database)\b/i,
    label: 'Backend',
    tasks: [{ title: 'Set up the backend, database and API', weight: 2, at: 0.3 }],
  },
];

// Sentences or bullet points that state a requirement
const REQUIREMENT = /\b(must|should|need(?:s)? to|required?|has to|have to|expected to|ensure)\b/i;
const MAX_REQUIREMENTS = 6;

/** One task per requirement the problem statement spells out: each bullet point, and sentences that say "must" */
function requirementsIn(text: string): StarterTask[] {
  const BULLET = /^\s*(?:[-*•·]|\d+[.)])\s+/;
  const picked: string[] = [];
  for (const line of text.split('\n')) {
    if (BULLET.test(line)) picked.push(line.replace(BULLET, '').trim());
    else picked.push(...line.split(/(?<=[.!?])\s+/).filter((s) => REQUIREMENT.test(s)));
  }
  return [...new Set(picked.map((s) => s.trim().replace(/[.;:]+$/, '')))]
    .filter((s) => s.length >= 12)
    .slice(0, MAX_REQUIREMENTS)
    .map((s) => ({ title: `Requirement: ${s.slice(0, 160)}`, weight: 2, reason: 'From the problem statement', at: 0.5 }));
}

/** The suggested tasks, in the order they fall due, without any the team already has */
export function starterTasks(input: { domain: string; problemStatement: string; existing: string[] }): StarterTask[] {
  const text = `${input.domain}\n${input.problemStatement}`;
  const extras = KINDS.filter((k) => k.words.test(text)).flatMap((k) => k.tasks.map((t) => ({ ...t, reason: k.label })));
  const have = new Set(input.existing.map((t) => t.trim().toLowerCase()));
  return [...BASICS, ...extras, ...requirementsIn(input.problemStatement)]
    .filter((t) => !have.has(t.title.toLowerCase()))
    .sort((a, b) => a.at - b.at);
}

/** The due date for a point between kickoff and the deadline, or null without a deadline */
export function dueAt(kickoff: string, deadline: string | null, at: number) {
  if (!deadline) return null;
  const start = new Date(kickoff).getTime();
  const end = new Date(deadline).getTime();
  if (!(end > start)) return null;
  return new Date(start + (end - start) * at).toISOString();
}

/** Where a task fell between an earlier hackathon's kickoff and deadline, from 0 to 1, for copying it to another */
export function positionIn(kickoff: string, deadline: string | null, due: string | null | undefined) {
  if (!due || !deadline) return 0.5;
  const start = new Date(kickoff).getTime();
  const end = new Date(deadline).getTime();
  if (!(end > start)) return 0.5;
  return Math.min(1, Math.max(0, (new Date(due).getTime() - start) / (end - start)));
}

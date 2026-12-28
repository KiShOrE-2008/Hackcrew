import { AiWriteUp, ProjectView } from './types';

/*
 * A first draft of the project write-up (Devpost style) put together from what the project already holds, without
 * AI: its pitch and description, tech stack, finished cards and milestones, what is still open, the team and links.
 * Gaps the team has to fill in are marked with [brackets]. When AI drafted the sections (routes/ai.ts), its text takes
 * their place; the title, team and links always come from here.
 */

const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n');

export function projectWriteUp(p: ProjectView, ai?: AiWriteUp) {
  const done = p.tasks.filter((t) => t.column === 'done');
  const open = p.tasks.filter((t) => t.column !== 'done' && t.column !== 'backlog');
  const milestones = p.milestones.filter((m) => m.done);
  const links = [
    p.links.demoUrl && `Live demo: ${p.links.demoUrl}`,
    p.links.videoUrl && `Demo video: ${p.links.videoUrl}`,
    p.links.repoUrl && !p.github?.private && `Code: ${p.links.repoUrl}`,
    p.links.deckUrl && `Pitch deck: ${p.links.deckUrl}`,
  ].filter((l): l is string => Boolean(l));
  const commits = p.github?.commits.length ? ` and ${p.github.commits.length}+ commits` : '';

  const sections = [
    `# ${p.title}`,
    p.tagline || '[One sentence: what it does and for whom]',
    p.hackathon ? `Built for ${p.hackathon.title}.` : '',
    '## Inspiration',
    ai?.inspiration || '[What problem did you see, and why does it matter to you?]',
    '## What it does',
    ai?.whatItDoes || p.description.trim() || '[Describe what someone can do with it, step by step]',
    '## How we built it',
    ai?.howWeBuiltIt ||
      (p.techStack.length ? `Built with ${p.techStack.join(', ')}.` : '[The languages, frameworks and services you used]'),
    !ai && milestones.length ? `Milestones we reached:\n${list(milestones.map((m) => m.title))}` : '',
    !ai && done.length ? `What we finished (${done.length} ${done.length === 1 ? 'card' : 'cards'}${commits}):\n${list(done.slice(0, 12).map((t) => t.title))}` : '',
    '## Challenges we ran into',
    ai?.challenges || '[What was harder than expected, and how you got past it]',
    '## Accomplishments we are proud of',
    ai?.accomplishments || '[The part that works best, or what you learned to do]',
    "## What's next",
    ai?.whatsNext || (open.length ? list(open.slice(0, 8).map((t) => t.title)) : '[What you would build with more time]'),
    '## Team',
    list(p.members.map((m) => `${m.name}${m.username ? ` (@${m.username})` : ''}`)),
    links.length ? `## Links\n${list(links)}` : '',
  ];
  return sections.filter(Boolean).join('\n\n') + '\n';
}

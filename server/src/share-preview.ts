/*
 * Link previews for shared profile and invite links. WhatsApp, Telegram, Discord and the like read a page's
 * og: tags without running the app, so for /u/<name> and /invite/<code> the server fills in who or what the link
 * is about before sending the page. Everything else keeps the general preview in index.html.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import { collections } from './db.js';
import { env } from './env.js';
import { escapeHtml } from './mailer.js';
import { findInvite } from './routes/invites.js';
import { publicProject } from './routes/showcase.js';

// The built page: next to the bundle on Vercel (copied there by scripts/build-vercel.mjs), or the client build
const SHELL_PATHS = [new URL('./index.html', import.meta.url), new URL('../../client/dist/index.html', import.meta.url)];
let shell: string | null | undefined;

function shellHtml() {
  if (shell === undefined) {
    const found = SHELL_PATHS.map((u) => fileURLToPath(u)).find((p) => existsSync(p));
    shell = found ? readFileSync(found, 'utf8') : null;
  }
  return shell;
}

interface Preview {
  title: string;
  description: string;
}

async function profilePreview(handle: string): Promise<Preview | null> {
  const { users, hackathons } = await collections();
  const user = await users.findOne({ handle: handle.toLowerCase(), profilePublic: true }, { projection: { name: 1, bio: 1 } });
  if (!user) return null;
  const count = await hackathons.countDocuments({ $or: [{ ownerId: user._id }, { memberIds: user._id }] });
  const facts = count ? `${count} ${count === 1 ? 'hackathon' : 'hackathons'} on Hackcrew. ` : '';
  return {
    title: `${user.name} on Hackcrew`,
    description: user.bio ? `${user.bio.slice(0, 160)}` : `${facts}See ${user.name}'s hackathons, results and projects.`,
  };
}

async function invitePreview(token: string): Promise<Preview | null> {
  const found = await findInvite(token);
  if (!found) return null;
  const { hackathon, inviterName } = found;
  return {
    title: `${inviterName} invited you to join ${hackathon.teamName || 'their team'}`,
    description: `For ${hackathon.title} on Hackcrew. Open the link to accept and see the deadlines, tasks and team.`,
  };
}

async function projectPreview(id: string): Promise<Preview | null> {
  const project = await publicProject(id);
  if (!project) return null;
  return {
    title: `${project.title} on Hackcrew`,
    description: (project.tagline || project.description || 'A hackathon project on Hackcrew.').slice(0, 200),
  };
}

/** The page with this link's own title and description in every preview tag */
function withPreview(html: string, preview: Preview, url: string) {
  // A "$" means something in a replacement ("$1"), so one in a title is doubled to stay a plain dollar sign
  const text = (s: string) => escapeHtml(s).replace(/\$/g, '$$$$');
  const title = text(preview.title);
  const description = text(preview.description);
  return html
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${title}$2`)
    .replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/, `$1${description}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${escapeHtml(url)}$2`)
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
}

/**
 * Express handler for /u/:handle, /p/:projectId and /invite/:token. A private profile or project, an old invite or
 * a database hiccup gets the page with the general preview (on Vercel this function is the only thing answering these paths)
 */
export async function sharePreview(req: Request, res: Response, next: NextFunction) {
  const html = shellHtml();
  // In development Vite serves the page itself
  if (!html) return next();
  let preview: Preview | null = null;
  try {
    preview = req.params.handle
      ? await profilePreview(String(req.params.handle))
      : req.params.projectId
        ? await projectPreview(String(req.params.projectId))
        : await invitePreview(String(req.params.token));
  } catch {
    // Fall back to the general preview
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(preview ? withPreview(html, preview, `${env.appUrl}${req.path}`) : html);
}

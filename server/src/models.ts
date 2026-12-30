import type { GitHubConnection } from './github-app.js';
import { env } from './env.js';
import type { CommitStamp } from './github.js';
import { ObjectId, type Binary } from 'mongodb';
import { z } from 'zod';
import type {
  FreeRange,
  HackathonResult,
  HackathonRetro,
  HackathonView,
  Milestone,
  ProjectActivity,
  ProjectGitHub,
  ProjectLinks,
  ProjectStatus,
  ProjectTask,
  ReminderSettings,
  SubmissionLinks,
  TaskView,
} from '../../client/src/lib/types.js';

export interface UserDoc {
  _id: ObjectId;
  email: string;
  name: string;
  passwordHash?: string;
  // True once the person has proven they own the email (verification link, password reset, Google or GitHub)
  emailVerified?: boolean;
  // Bumped to sign out every existing session for the account
  sessionVersion?: number;
  googleId?: string;
  // GitHub's numeric account id, as a string
  githubId?: string;
  avatarUrl?: string;
  // Notifications generated before this time count as read
  notificationsReadAt?: Date;
  // The username: unique, lower case, also the public profile address /u/<handle>
  handle?: string;
  // The public profile is private unless profilePublic is true
  profilePublic?: boolean;
  bio?: string;
  hiddenHackathonIds?: ObjectId[];
  // Projects are left off the public profile unless listed here
  profileProjectIds?: ObjectId[];
  // Profile links by platform (see social-links.ts), stored as full https URLs
  links?: Record<string, string>;
  // Device notifications switched off by topic (friends, invites, tasks, deadlines); missing means on
  notificationPrefs?: Partial<Record<'friends' | 'invites' | 'tasks' | 'deadlines' | 'activity' | 'chat', boolean>>;
  // Hash of the secret in the person's calendar subscription link; changing it turns the old link off
  calendarTokenHash?: string;
  // The browser's time zone (e.g. "Asia/Kolkata"), so days and evening reminders follow the person's clock
  timeZone?: string;
  // Activity notifications already sent ("week:2026-12-28", "streak:2026-12-26"), the latest few
  nudgesSent?: string[];
  // The Discord account linked for the bot's commands
  discord?: { id: string; name: string };
  // Joined the friends leaderboard, which shows their totals and streaks to friends who joined too
  onLeaderboard?: boolean;
  // Shown on the public profile and in the teammate search
  lookingForTeam?: boolean;
  skills?: string[];
  // Repositories shared through the GitHub App; separate from signing in with GitHub
  githubRepos?: GitHubConnection;
  // Demo accounts are throwaway: MongoDB deletes them (and their hackathons) at expiresAt
  isDemo?: boolean;
  expiresAt?: Date;
  createdAt: Date;
}

// Hackathons are stored as one document each, with tasks and team embedded
/** A Discord channel connected to a hackathon or project (see discord.ts), and why the last update was refused */
export interface DiscordChannelLink {
  channelId: string;
  channelName: string;
  connectedAt: Date;
  problem?: string;
  // The last day (UTC) the morning plan was posted
  planDay?: string;
}

/** An idea on a hackathon's idea board */
export interface IdeaDoc {
  id: string;
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  // Account ids of the teammates who voted for it
  votes: string[];
  createdAt: string;
}

export type HackathonDoc = Omit<HackathonView, 'id' | 'role' | 'version' | 'ideas'> & {
  _id: ObjectId;
  ideas?: IdeaDoc[];
  // The idea chosen as the project (its title and description became the problem statement)
  chosenIdeaId?: string;
  ownerId: ObjectId;
  // Accounts that accepted an invite and can view and edit the hackathon
  memberIds: ObjectId[];
  // Incremented on every edit; an update must name the version it started from
  version: number;
  // Reminder emails already sent, as "<deadline ISO>|<days before>"
  remindersSent?: string[];
  lastTeamEmailAt?: Date;
  // The code (and QR code) anyone can join the team with until it expires; only the team lead sees it
  joinLink?: { code: string; expiresAt: Date };
  // Hours each member marked as free, by account id (see routes/availability.ts)
  availability?: Record<string, FreeRange[]>;
  // The Discord channel that gets this hackathon's updates
  discord?: DiscordChannelLink;
  // When the status last became submitted or completed; removed if it goes back to in progress
  submittedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  expiresAt?: Date;
};

export interface InviteDoc {
  _id: ObjectId;
  hackathonId: ObjectId;
  operativeId: string;
  email: string;
  // Set when a friend was invited by account: they can accept in the app without the email link
  inviteeUserId?: ObjectId;
  // Invited by username before being friends: hidden from them until they accept the friend request
  waitingForFriendship?: boolean;
  invitedBy: ObjectId;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface ProjectInviteDoc {
  userId: ObjectId;
  invitedBy: ObjectId;
  invitedAt: Date;
  // Not friends yet: the invitee sees it only after accepting the inviter's friend request
  waitingForFriendship: boolean;
}

/** A project with its board, milestones and history embedded */
export interface ProjectDoc {
  _id: ObjectId;
  ownerId: ObjectId;
  // Collaborators (not the owner), with who added them; memberIds mirrors it for access checks
  memberIds: ObjectId[];
  members: { userId: ObjectId; addedBy: ObjectId; addedAt: Date }[];
  // Invitations not yet accepted or declined
  pendingInvites?: ProjectInviteDoc[];
  title: string;
  tagline: string;
  description: string;
  status: ProjectStatus;
  hackathonId: ObjectId | null;
  techStack: string[];
  links: ProjectLinks;
  startDate: string | null;
  targetDate: string | null;
  tasks: ProjectTask[];
  milestones: Milestone[];
  // Newest last, capped so the document stays small
  activity: ProjectActivity[];
  // The last snapshot read from the GitHub repository in links.repoUrl
  github?: Omit<ProjectGitHub, 'url' | 'syncedAt' | 'private' | 'live'> & {
    syncedAt: Date | null;
    // Missing on snapshots from before repositories could be connected
    private?: boolean;
    live?: boolean;
    // Set when it was read through someone's connection, to match GitHub's messages to projects
    repoId?: number;
    installationId?: number;
    // Who committed when, for the activity heatmaps; never sent to the page
    commitLog?: CommitStamp[];
    // The commits seen by the last successful read, so only newer ones can move cards. Missing until there was one
    readShas?: string[];
  };
  // Its public page at /p/<id>, when the owner turned it on, with the pictures chosen for it (see routes/showcase.ts)
  showcase?: { screenshots: ObjectId[]; publishedAt: Date };
  // The highest card number handed out so far (see ProjectTask.number)
  cardCounter?: number;
  // Who picked the repository from their connected GitHub; it is read with their access while they are on the project
  repoLinkedBy?: ObjectId;
  // The Discord channel that gets this project's updates; never sent to the page
  discord?: DiscordChannelLink;
  createdAt: Date;
  updatedAt: Date;
  expiresAt?: Date;
}

/** A file on a hackathon task or a project card, kept in Vercel Blob (see routes/files.ts) */
export interface FileDoc {
  _id: ObjectId;
  kind: 'hackathon' | 'project';
  parentId: ObjectId;
  itemId: string;
  uploaderId: ObjectId;
  uploaderName: string;
  name: string;
  size: number;
  contentType: string;
  // The private blob's address and path in the store
  url: string;
  pathname: string;
  createdAt: Date;
}

/** A message in the chat of a hackathon's team or a project (see routes/chat.ts) */
export interface ChatMessageDoc {
  _id: ObjectId;
  kind: 'hackathon' | 'project';
  parentId: ObjectId;
  authorId: ObjectId;
  authorName: string;
  text: string;
  createdAt: Date;
  // Moves on every edit and deletion, so open chats pick those up too
  updatedAt: Date;
  editedAt?: Date;
  deletedAt?: Date;
  // A year after it was sent, or with the demo account
  expiresAt: Date;
}

/** How far one person has read one chat */
export interface ChatReadDoc {
  _id: ObjectId;
  userId: ObjectId;
  parentId: ObjectId;
  readAt?: Date;
  // Last had the chat open in front of them, and was last notified about it
  seenAt?: Date;
  notifiedAt?: Date;
}

/** A person's certificate from a hackathon: a file in Vercel Blob, or a link to the organiser's own page */
export interface CertificateDoc {
  _id: ObjectId;
  hackathonId: ObjectId;
  userId: ObjectId;
  name: string;
  link?: string;
  file?: { url: string; contentType: string };
  // Shown on the person's public profile, next to the hackathon
  onProfile: boolean;
  createdAt: Date;
  // Demo certificates go with the demo account
  expiresAt?: Date;
}

/** The picture in link previews of a project's public page, drawn by the owner's browser (see routes/showcase.ts) */
export interface PreviewCardDoc {
  // The project's id
  _id: ObjectId;
  image: Binary;
  // What it was drawn from, to notice when it is out of date
  signature: string;
  updatedAt: Date;
}

/** A comment on a hackathon task or a project card (see routes/comments.ts) */
export interface CommentDoc {
  _id: ObjectId;
  kind: 'hackathon' | 'project';
  // The hackathon or project, and the task or card in it
  parentId: ObjectId;
  itemId: string;
  authorId: ObjectId;
  authorName: string;
  text: string;
  mentions: ObjectId[];
  createdAt: Date;
  // Demo comments go with the demo account
  expiresAt?: Date;
}

/** A hackathon listed on the Discover page (see routes/events.ts) */
export interface EventDoc {
  _id: ObjectId;
  title: string;
  domain: string;
  mode: HackathonView['mode'];
  websiteLink: string;
  kickoffDate: string;
  registrationDeadline: string | null;
  submissionDeadline: string;
  finalPresentationDate: string | null;
  // Who listed it, from which of their hackathons
  listedBy: ObjectId;
  hackathonId: ObjectId;
  // People who added it to their own hackathons
  addedBy: ObjectId[];
  // People who want a reminder before registration closes, with the reminders each has had ("<date>|<days>")
  followers?: { userId: ObjectId; sent: string[] }[];
  // People who reported it as spam or wrong; it is hidden from others once it has HIDE_AFTER_REPORTS
  reports?: { userId: ObjectId; reason: string; at: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

/** A friend request, or a friendship once accepted. pairKey is the two ids sorted, so a pair exists once */
export interface FriendshipDoc {
  _id: ObjectId;
  requesterId: ObjectId;
  addresseeId: ObjectId;
  pairKey: string;
  status: 'pending' | 'accepted';
  createdAt: Date;
  acceptedAt?: Date;
}

export const friendPairKey = (a: ObjectId, b: ObjectId) => [a.toHexString(), b.toHexString()].sort().join(':');

export const DEFAULT_SUBMISSION: SubmissionLinks = { repoUrl: '', demoVideoUrl: '', deckUrl: '', projectUrl: '' };
export const DEFAULT_RESULT: HackathonResult = { outcome: 'pending', placement: '', prize: '', notes: '' };
export const DEFAULT_RETRO: Required<HackathonRetro> = { wentWell: '', change: '', judgeNotes: '', scores: [] };
export const DEFAULT_REMINDERS: ReminderSettings = { enabled: true, daysBefore: [7, 3, 1] };

/** Weighted share of completed tasks, as a whole percentage */
export function computeCompletion(tasks: Pick<TaskView, 'completed' | 'weight'>[]) {
  const total = tasks.reduce((sum, t) => sum + t.weight, 0);
  const done = tasks.filter((t) => t.completed).reduce((sum, t) => sum + t.weight, 0);
  return total ? Math.round((done / total) * 100) : 0;
}

/** Access filter: the hackathon's owner or one of its members */
export function accessFilter(userId: ObjectId) {
  return { $or: [{ ownerId: userId }, { memberIds: userId }] };
}

export function toHackathonView(doc: HackathonDoc, viewerId?: ObjectId): HackathonView {
  // Older documents may lack newer fields or still carry removed ones (notifications, rules)
  const {
    _id,
    ownerId,
    memberIds: _memberIds,
    version,
    remindersSent: _remindersSent,
    lastTeamEmailAt: _lastTeamEmailAt,
    submittedAt: _submittedAt,
    joinLink: _joinLink,
    availability: _availability,
    discord: _discord,
    ideas,
    chosenIdeaId,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    expiresAt: _expiresAt,
    ...rest
  } = doc;
  const { notifications: _n, rules: _r, ...fields } = rest as typeof rest & { notifications?: unknown; rules?: unknown };
  return {
    ...fields,
    id: _id.toHexString(),
    registrationDeadline: fields.registrationDeadline ?? null,
    shortlistDate: fields.shortlistDate ?? null,
    finalPresentationDate: fields.finalPresentationDate ?? null,
    submission: { ...DEFAULT_SUBMISSION, ...fields.submission },
    result: { ...DEFAULT_RESULT, ...fields.result },
    retro: { ...DEFAULT_RETRO, ...fields.retro },
    reminders: { ...DEFAULT_REMINDERS, ...fields.reminders },
    operatives: (fields.operatives ?? []).map((o) => ({
      ...o,
      userId: o.userId ?? null,
      invitePending: Boolean(o.invitePending),
      awaitingFriend: Boolean(o.awaitingFriend),
      joinedAt: o.joinedAt ?? null,
    })),
    tasks: (fields.tasks ?? []).map((t) => ({
      ...t,
      assigneeId: t.assigneeId ?? null,
      dueDate: t.dueDate ?? null,
      completedAt: t.completedAt ?? null,
      completedBy: t.completedBy ?? null,
    })),
    ideas: (ideas ?? [])
      .map((i) => ({
        id: i.id,
        title: i.title,
        description: i.description,
        authorName: i.authorName,
        votes: i.votes.length,
        voted: Boolean(viewerId && i.votes.includes(viewerId.toHexString())),
        canRemove: Boolean(viewerId && (i.authorId === viewerId.toHexString() || ownerId.equals(viewerId))),
        chosen: i.id === chosenIdeaId,
        createdAt: i.createdAt,
      }))
      .reverse(),
    listedEventId: fields.listedEventId ?? null,
    fromEventId: fields.fromEventId ?? null,
    role: viewerId && !ownerId.equals(viewerId) ? 'member' : 'owner',
    version: version ?? 0,
  };
}

/** Whether the account may open the admin page: a verified email listed in ADMIN_EMAILS */
export const isAdmin = (user: Pick<UserDoc, 'email' | 'emailVerified' | 'isDemo'>) =>
  Boolean(user.emailVerified && !user.isDemo && env.adminEmails.includes(user.email.toLowerCase()));

export function toPublicUser(user: UserDoc) {
  return {
    id: user._id.toHexString(),
    email: user.email,
    name: user.name,
    username: user.handle ?? null,
    avatarUrl: user.avatarUrl ?? null,
    hasPassword: Boolean(user.passwordHash),
    hasGoogle: Boolean(user.googleId),
    hasGithub: Boolean(user.githubId),
    emailVerified: Boolean(user.emailVerified),
    isDemo: Boolean(user.isDemo),
    isAdmin: isAdmin(user),
    canChangeEmail: !user.isDemo && env.canSendMail,
    createdAt: user.createdAt.toISOString(),
    expiresAt: user.expiresAt?.toISOString() ?? null,
  };
}

export type HackathonFields = Omit<HackathonView, 'id' | 'code' | 'role' | 'version' | 'ideas'>;

/** New hackathon documents for a user, in the given order (newest first when listed) */
export function toHackathonDocs(list: HackathonFields[], ownerId: ObjectId, expiresAt?: Date): HackathonDoc[] {
  const now = Date.now();
  return list.map((h, i) => {
    const _id = new ObjectId();
    const createdAt = new Date(now - i);
    return {
      ...h,
      completion: computeCompletion(h.tasks),
      _id,
      code: generateHackathonCode(_id),
      ownerId,
      memberIds: [],
      version: 0,
      createdAt,
      updatedAt: createdAt,
      ...(expiresAt ? { expiresAt } : {}),
    };
  });
}

export const isoDate = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
const optionalDate = isoDate.nullable().default(null);
// Only http(s) links, so nothing like javascript: can be stored and rendered as a link
export const link = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Links must start with http:// or https://');

const taskSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(300),
  completed: z.boolean(),
  weight: z.number().int().min(1).max(3),
  assigneeId: z.string().max(100).nullable().default(null),
  assigneeName: z.string().max(200),
  assigneeAvatar: z.string().max(2000),
  dueDate: optionalDate,
});

// userId, invitePending and joinedAt are managed by the server, so clients cannot set them
const operativeSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().max(320),
  role: z.string().max(100),
  avatar: z.string().max(2000),
});

const submissionSchema = z.object({
  repoUrl: link.default(''),
  demoVideoUrl: link.default(''),
  deckUrl: link.default(''),
  projectUrl: link.default(''),
});

const resultSchema = z.object({
  outcome: z.enum(['pending', 'participated', 'shortlisted', 'finalist', 'winner']).default('pending'),
  placement: z.string().trim().max(100).default(''),
  prize: z.string().trim().max(200).default(''),
  notes: z.string().max(2000).default(''),
});

const retroSchema = z.object({
  wentWell: z.string().max(3000).default(''),
  change: z.string().max(3000).default(''),
  judgeNotes: z.string().max(3000).default(''),
  scores: z
    .array(
      z
        .object({
          criterion: z.string().trim().min(1).max(60),
          score: z.number().min(0).max(1000),
          outOf: z.number().positive().max(1000),
        })
        .refine((s) => s.score <= s.outOf, 'A score cannot be higher than its maximum')
    )
    .max(12)
    .default([]),
});

const remindersSchema = z.object({
  enabled: z.boolean().default(true),
  daysBefore: z
    .array(z.number().int().min(1).max(30))
    .max(5)
    .default([7, 3, 1])
    .transform((days) => [...new Set(days)].sort((a, b) => b - a)),
});

const editableFields = {
  title: z.string().trim().min(1).max(200),
  teamName: z.string().trim().min(1).max(200),
  domain: z.string().trim().max(200),
  psId: z.string().trim().max(100),
  problemStatement: z.string().max(10000),
  status: z.enum(['not_started', 'in_progress', 'submitted', 'completed']),
  priority: z.enum(['high', 'medium', 'low']),
  completion: z.number().min(0).max(100),
  timeRemaining: z.string().max(100).default(''),
  kickoffDate: isoDate,
  registrationDeadline: optionalDate,
  submissionDeadline: isoDate.nullable(),
  shortlistDate: optionalDate,
  finalPresentationDate: optionalDate,
  bannerImage: z.string().max(2000).default(''),
  mode: z.enum(['online', 'offline', 'hybrid']).nullable(),
  websiteLink: link.nullable().transform((v) => v || null),
  tasks: z.array(taskSchema).max(500),
  submission: submissionSchema.default(DEFAULT_SUBMISSION),
  result: resultSchema.default(DEFAULT_RESULT),
  retro: retroSchema.default(DEFAULT_RETRO),
  reminders: remindersSchema.default(DEFAULT_REMINDERS),
};

/** A new hackathon (create and import); id, code and ownership are assigned by the server */
export const hackathonInputSchema = z.object({ ...editableFields, operatives: z.array(operativeSchema).max(50) });

/**
 * An edit. The team list is left out (it changes only through the team endpoints), and version must
 * match the stored one so two people editing at once cannot silently overwrite each other.
 */
export const hackathonUpdateSchema = z.object({ ...editableFields, version: z.number().int().min(0) });

export function generateHackathonCode(id: ObjectId): string {
  return `#HCK-${id.toHexString().slice(-4).toUpperCase()}`;
}

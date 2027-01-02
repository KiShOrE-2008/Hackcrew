// Shared types for hackathons. HackathonView is both what the UI renders and what the API
// stores in MongoDB (see server/src/models.ts), with tasks and team embedded.
// The server imports this file as types only, so keep it free of runtime code.

export type HackathonStatus = 'not_started' | 'in_progress' | 'submitted' | 'completed';
export type HackathonPriority = 'high' | 'medium' | 'low';
export type HackathonMode = 'online' | 'offline' | 'hybrid';
export type HackathonOutcome = 'pending' | 'participated' | 'shortlisted' | 'finalist' | 'winner';

/** Links a submission usually needs; empty string means not added yet */
export interface SubmissionLinks {
  repoUrl: string;
  demoVideoUrl: string;
  deckUrl: string;
  projectUrl: string;
}

export interface HackathonResult {
  outcome: HackathonOutcome;
  placement: string;
  prize: string;
  notes: string;
}

/** The team's notes after a hackathon: what to keep doing and what to change next time */
export interface HackathonRetro {
  wentWell: string;
  change: string;
  // What the judges said, and how they scored each criterion (older notes have neither)
  judgeNotes?: string;
  scores?: JudgeScore[];
}

/** A teammate named on an expense; the name is kept so the sums still read right if they leave the team */
export interface MoneyPerson {
  id: string;
  name: string;
}

/** Something one teammate paid for, split equally among the people it was for. Amounts are whole cents */
export interface Expense {
  id: string;
  title: string;
  amount: number;
  paidBy: MoneyPerson;
  splitAmong: MoneyPerson[];
  // Account that added it
  addedBy: string;
  createdAt: string;
}

/** A hackathon's shared costs and how the team splits the prize; only the team sees it */
export interface HackathonMoney {
  currency: string;
  expenses: Expense[];
  // Shares by operative id: 1 each is an equal split, 2 gets twice as much, 0 gets nothing. Missing means 1
  prize: { amount: number; refundFirst: boolean; shares: Record<string, number> } | null;
}

/** An idea on the hackathon's idea board, as the viewer sees it */
export interface IdeaView {
  id: string;
  title: string;
  description: string;
  authorName: string;
  votes: number;
  // The viewer voted for it, may remove it (its author or the team lead), and it was chosen as the project
  voted: boolean;
  canRemove: boolean;
  chosen: boolean;
  createdAt: string;
}

/** One judging criterion and the team's score on it, e.g. Innovation 8 out of 10 */
export interface JudgeScore {
  criterion: string;
  score: number;
  outOf: number;
}

/** Emails sent to everyone on the team with an account, this many days before the submission deadline */
export interface ReminderSettings {
  enabled: boolean;
  daysBefore: number[];
}

export interface HackathonView {
  id: string;
  code: string;
  title: string;
  teamName: string;
  domain: string;
  psId: string;
  problemStatement: string;
  status: HackathonStatus;
  priority: HackathonPriority;
  completion: number;
  timeRemaining: string;
  kickoffDate: string;
  registrationDeadline: string | null;
  submissionDeadline: string | null;
  shortlistDate: string | null;
  finalPresentationDate: string | null;
  bannerImage: string;
  mode: HackathonMode | null;
  websiteLink: string | null;
  operatives: OperativeView[];
  tasks: TaskView[];
  submission: SubmissionLinks;
  result: HackathonResult;
  // Filled in by the server for older hackathons
  retro?: HackathonRetro;
  // Expenses and the prize split; changed only through their own endpoints
  money?: HackathonMoney;
  // The judges' criteria as a checklist; changed only through its own endpoint
  judging?: JudgingItem[];
  // The idea board, newest first; set by the server and changed only through its own endpoints
  ideas?: IdeaView[];
  reminders: ReminderSettings;
  // Set by the server: the Discover listing made from this hackathon, and the listing it was added from
  listedEventId?: string | null;
  fromEventId?: string | null;
  // Set by the server: whether the viewer owns the hackathon or was invited, and the edit version
  role?: 'owner' | 'member';
  version?: number;
}

/**
 * An upcoming hackathon a team listed for everyone to find on the Discover page. Only what the organiser publishes:
 * never the team, problem statement or tasks of the hackathon it was listed from
 */
export interface DiscoverEvent {
  id: string;
  title: string;
  domain: string;
  mode: HackathonMode | null;
  websiteLink: string;
  kickoffDate: string;
  registrationDeadline: string | null;
  submissionDeadline: string;
  finalPresentationDate: string | null;
  // How many people added it to their hackathons
  added: number;
  // Set for the viewer: they listed it, reported it, or already added it
  mine: boolean;
  reported: boolean;
  // The viewer asked to be reminded before registration closes
  following: boolean;
  addedHackathonId: string | null;
}

/** The code and link anyone can join a hackathon's team with; the QR code holds the link */
export interface JoinLink {
  // "ABCD-EFGH"
  code: string;
  url: string;
  expiresAt: string;
}

/** A stretch of free time: start and end in minutes since 1970, so it means the same in every time zone */
export type FreeRange = [start: number, end: number];

/** A teammate who has joined, and when they are free. ranges is null until they have marked something */
export interface TeammateHours {
  operativeId: string;
  name: string;
  isMe: boolean;
  ranges: FreeRange[] | null;
}

/** What the submission check found out about one link */
export interface LinkCheck {
  key: keyof SubmissionLinks;
  // private: it opens only for people who are signed in or invited. unsure: the site refuses automatic checks
  state: 'ok' | 'missing' | 'private' | 'broken' | 'unsure';
  message: string;
}

/** Someone's certificate from a hackathon, as their team sees it */
export interface CertificateView {
  id: string;
  name: string;
  personName: string;
  // Where it opens: the organiser's page, or the uploaded file
  href: string;
  mine: boolean;
  onProfile: boolean;
}

/** One hit of the search over everything */
export interface SearchHit {
  id: string;
  title: string;
  detail: string;
  url: string;
}

export interface SearchResults {
  hackathons: SearchHit[];
  tasks: SearchHit[];
  projects: SearchHit[];
  people: SearchHit[];
}

/** A file attached to a hackathon task or a project card */
export interface AttachmentView {
  id: string;
  name: string;
  size: number;
  contentType: string;
  uploaderName: string;
  createdAt: string;
  // The uploader, or the team lead, can remove it
  canRemove: boolean;
}

/** A message in a hackathon's or project's team chat */
export interface ChatMessage {
  id: string;
  authorId: string;
  authorName: string;
  // Empty once deleted
  text: string;
  createdAt: string;
  edited: boolean;
  deleted: boolean;
  mine: boolean;
}

/** A comment on a hackathon task or a project card, seen by everyone on that team */
export interface CommentView {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  // Teammates mentioned with @username
  mentions: string[];
  createdAt: string;
  mine: boolean;
}

/** A person on the team list. userId is set once they have accepted an invite and have an account */
export interface OperativeView {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar: string;
  userId?: string | null;
  // Current username of a teammate who has joined (or a friend invited by account), filled in by the server
  username?: string | null;
  // A friend invited by account, before they accept
  invitedUserId?: string | null;
  // Invited by username before being friends: the invite waits until they accept the friend request
  awaitingFriend?: boolean;
  invitePending?: boolean;
  joinedAt?: string | null;
}

export interface TaskView {
  id: string;
  title: string;
  completed: boolean;
  weight: number;
  // Id of the operative the task is assigned to; the name is kept for display
  assigneeId?: string | null;
  assigneeName: string;
  assigneeAvatar: string;
  dueDate?: string | null;
  // Set by the server when the task is ticked off, and cleared when it is unticked: when, and by which account
  completedAt?: string | null;
  completedBy?: string | null;
  // Someone on the team asked for help with it; set only by the server and cleared when it is done
  stuck?: { by: string; at: string } | null;
}

/** One thing the judges look for, and whether the project shows it yet */
export interface JudgingItem {
  id: string;
  criterion: string;
  note: string;
  covered: boolean;
}

export type NotificationKind = 'urgent' | 'team' | 'system';

/** Generated by the server from deadlines, tasks and team activity */
export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  description: string;
  time: string;
  unread: boolean;
  hackathonId: string | null;
  // Where the notification leads when it is not about one hackathon, e.g. "/friends"
  link?: string | null;
}

/** A task assigned to the signed-in user, with the hackathon it belongs to */
export interface MyTask extends TaskView {
  hackathonId: string;
  hackathonTitle: string;
  hackathonDeadline: string | null;
}

/** One hackathon as it appears on a profile: no problem statement, tasks or teammates' details */
export interface ProfileHackathon {
  id: string;
  title: string;
  teamName: string;
  domain: string;
  status: HackathonStatus;
  kickoffDate: string;
  submissionDeadline: string | null;
  finalPresentationDate: string | null;
  // The person's own role on the team list, e.g. "Frontend lead"
  role: string;
  position: 'Team lead' | 'Member';
  result: Pick<HackathonResult, 'outcome' | 'placement' | 'prize'>;
  // When the team marked it submitted (the submission deadline for ones submitted before this was recorded);
  // null while it is not submitted
  submittedAt: string | null;
  projectUrl: string;
  // The person's own certificates; a public profile has only the ones they chose to show
  certificates?: { id: string; name: string; href: string }[];
  // Only sent to the owner of the profile: whether it is left off the public page
  hidden?: boolean;
}

export interface PublicProfile {
  name: string;
  handle: string;
  bio: string;
  // Profile links by platform id, e.g. { github: "https://github.com/name" }
  links: Record<string, string>;
  memberSince: string;
  hackathons: ProfileHackathon[];
  projects: ProfileProject[];
  // The person's own dated work, for the activity heatmap, newest first
  activity: ProfileActivity[];
  // Open to joining a team, and what they bring
  lookingForTeam: boolean;
  skills: string[];
}

/** Someone with a public profile who is looking for a team, as the teammate search lists them */
export interface TeammateCandidate {
  name: string;
  handle: string;
  bio: string;
  skills: string[];
  hackathons: number;
  wins: number;
}

/**
 * One thing the person did: a hackathon task they ticked off, an update they made to a project (a card moved, a
 * milestone reached, …) or a commit they pushed to a project's repository. Only the time, the kind and which
 * hackathon or project it was on (one the profile already lists), never the content
 */
export interface ProfileActivity {
  at: string;
  kind: 'task' | 'update' | 'commit';
  hackathonId?: string;
  projectId?: string;
}

/** A teammate's dated work on one hackathon, for the team heatmap on its page */
export interface TeamActivity {
  // The teammate's operative id on the hackathon
  operativeId: string;
  at: string;
  kind: 'task' | 'update' | 'commit';
}

/** The signed-in user's own profile settings, with every hackathon including hidden ones */
export interface ProfileSettings extends PublicProfile {
  handle: string;
  isPublic: boolean;
  canBePublic: boolean;
}

/** One person on the friends leaderboard; only people who joined it are on it */
export interface LeaderboardRow {
  userId: string;
  name: string;
  username: string;
  profilePublic: boolean;
  isMe: boolean;
  // As their public profile would count them: hidden hackathons are left out
  hackathons: number;
  wins: number;
  currentStreak: number;
  longestStreak: number;
}

/** Someone shown in friend lists and search results */
export interface PersonSummary {
  userId: string;
  name: string;
  username: string;
  // Whether /u/<username> can be opened
  profilePublic: boolean;
}

export interface FriendRequest {
  id: string;
  person: PersonSummary;
  createdAt: string;
  // Teams and projects they also invited you to; the invitations arrive once you accept
  heldInvites?: string[];
}

export interface FriendsOverview {
  friends: (PersonSummary & { since: string })[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

/** A team invite addressed to the signed-in user's account */
export interface TeamInvite {
  id: string;
  hackathonId: string;
  hackathonTitle: string;
  teamName: string;
  role: string;
  invitedBy: string;
  createdAt: string;
}

// --- Projects ---------------------------------------------------------------

export type ProjectStatus = 'idea' | 'building' | 'paused' | 'shipped' | 'archived';
export type BoardColumn = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'high' | 'medium' | 'low';

/** Links a project usually has; empty string means not added yet */
export interface ProjectLinks {
  repoUrl: string;
  demoUrl: string;
  videoUrl: string;
  deckUrl: string;
}

/** A card on the project board. assigneeId is a collaborator's account id */
export interface ProjectTask {
  id: string;
  title: string;
  notes: string;
  column: BoardColumn;
  priority: TaskPriority;
  assigneeId: string | null;
  dueDate: string | null;
  milestoneId: string | null;
  createdAt: string;
  // Set when the card reaches Done, cleared if it leaves Done
  completedAt: string | null;
  // Who assigned the card to its current assignee, and when
  assignedBy: string | null;
  assignedAt: string | null;
  // Pull request number in the project's GitHub repository; the card moves to Done when it is merged
  pullRequest?: number | null;
  // Short number within the project, shown as C-12; a commit saying "done C-12" moves the card to Done
  number?: number;
}

export interface Milestone {
  id: string;
  title: string;
  dueDate: string | null;
  done: boolean;
  doneAt: string | null;
}

export interface GitHubCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
  url: string;
}

export interface GitHubPull {
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged';
  author: string;
  updatedAt: string;
  mergedAt: string | null;
  url: string;
}

/** What Hackcrew last read from the project's public GitHub repository */
/** A repository someone can pick from their connected GitHub */
export interface GitHubRepoChoice {
  id: number;
  name: string;
  // "owner/name"
  fullName: string;
  url: string;
  description: string;
  homepage: string;
  private: boolean;
  language: string | null;
  pushedAt: string | null;
}

/** Which GitHub accounts the signed-in person shares repositories from */
export interface GitHubAccess {
  // Off when the server has no GitHub App, and for demo accounts
  available: boolean;
  login: string | null;
  accounts: { name: string; isOrganization: boolean }[];
}

export interface ProjectGitHub {
  // "owner/name", taken from the project's code repository link
  repo: string;
  url: string;
  // Read through the GitHub App from someone's private repository
  private: boolean;
  // GitHub tells Hackcrew about pushes and pull requests, so nobody has to refresh
  live: boolean;
  syncedAt: string | null;
  // Why the last sync failed, e.g. the repository is private or does not exist
  error: string | null;
  info: {
    description: string;
    defaultBranch: string;
    stars: number;
    forks: number;
    openIssues: number;
    language: string | null;
    pushedAt: string | null;
  } | null;
  commits: GitHubCommit[];
  pulls: GitHubPull[];
}

/** One line of the project's history, read as "<actorName> <text>" */
export interface ProjectActivity {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  text: string;
}

/** Someone invited to a project who has not accepted yet */
export interface ProjectInvitee {
  userId: string;
  name: string;
  username: string;
  invitedAt: string;
  // Not friends yet: the invitation reaches them once they accept the friend request
  waitingForFriendship: boolean;
}

/** A project invitation addressed to the signed-in user */
export interface ProjectInvite {
  projectId: string;
  projectTitle: string;
  tagline: string;
  invitedBy: string;
  invitedAt: string;
}

export interface ProjectMember {
  userId: string;
  name: string;
  username: string;
  position: 'owner' | 'collaborator';
  addedAt: string;
}

export interface ProjectHackathonLink {
  id: string;
  title: string;
  teamName: string;
  // Whether the viewer is on the hackathon's team and can open it
  canOpen: boolean;
}

export interface ProjectView {
  id: string;
  title: string;
  tagline: string;
  description: string;
  status: ProjectStatus;
  techStack: string[];
  links: ProjectLinks;
  startDate: string | null;
  targetDate: string | null;
  hackathon: ProjectHackathonLink | null;
  members: ProjectMember[];
  invited: ProjectInvitee[];
  tasks: ProjectTask[];
  milestones: Milestone[];
  // Newest first
  activity: ProjectActivity[];
  // Null when the code repository link is not a GitHub repository
  github: ProjectGitHub | null;
  progress: number;
  role: 'owner' | 'collaborator';
  createdAt: string;
  updatedAt: string;
}

/** A project as listed on the Projects page */
export interface ProjectSummary {
  id: string;
  title: string;
  tagline: string;
  status: ProjectStatus;
  techStack: string[];
  targetDate: string | null;
  hackathon: ProjectHackathonLink | null;
  members: Pick<ProjectMember, 'userId' | 'name' | 'username'>[];
  counts: { total: number; done: number; inProgress: number; overdue: number; mine: number };
  nextMilestone: Pick<Milestone, 'id' | 'title' | 'dueDate'> | null;
  progress: number;
  role: 'owner' | 'collaborator';
  updatedAt: string;
}

/** A project card assigned to the signed-in user, with the project it belongs to */
export interface MyProjectTask extends ProjectTask {
  projectId: string;
  projectTitle: string;
}

/** Someone who can be added to a project: a friend, or a teammate from the linked hackathon */
export interface ProjectCandidate extends PersonSummary {
  source: 'friend' | 'teammate';
}

/** A project as it appears on a profile */
export interface ProfileProject {
  id: string;
  title: string;
  tagline: string;
  status: ProjectStatus;
  techStack: string[];
  repoUrl: string;
  demoUrl: string;
  hackathonTitle: string | null;
  position: 'Owner' | 'Collaborator';
  progress: number;
  // It has its own public page at /p/<id>
  hasPage: boolean;
  // Only sent to the owner of the profile: whether it is on the public page (projects are off by default)
  shown?: boolean;
}

/** A project's own public page at /p/<id>, readable by anyone */
export interface PublicProject {
  id: string;
  title: string;
  tagline: string;
  description: string;
  status: ProjectStatus;
  techStack: string[];
  links: ProjectLinks;
  hackathon: { title: string; outcome: HackathonOutcome; placement: string } | null;
  // The owner, and collaborators who have a public profile; everyone else is only counted
  team: { name: string; handle: string | null }[];
  others: number;
  screenshots: { id: string; name: string }[];
}

/** The owner's settings for that page: whether it is on, and the pictures on the project's cards to choose from */
export interface ShowcaseSettings {
  on: boolean;
  images: { id: string; name: string; picked: boolean }[];
  // What the picture in link previews shows, and whether the saved one is out of date
  card: { signature: string; stale: boolean; title: string; tagline: string; award: string; imageId: string | null };
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'alert' | 'info' | 'warning';
  title: string;
  message: string;
  action?: { label: string; run: () => void };
}

/** The Discord channel a hackathon's updates go to, and why the last one was refused */
export interface DiscordChannel {
  name: string;
  problem: string | null;
}

/** A one-time code to send the Discord bot, and the link that adds the bot to a server */
export interface DiscordCode {
  code: string;
  inviteUrl: string;
  minutes: number;
}

/** An event read from its Unstop link, for the person to check before adding it */
export interface EventImport {
  title: string;
  url: string;
  mode: HackathonMode | null;
  registrationDeadline: string | null;
  teamSize: { min: number; max: number } | null;
  rounds: { title: string; ends: string }[];
}

/** What AI found in an event page's pasted text. The deadline is the page's own words, never worked out by the AI */
export interface AiEvent {
  title: string;
  mode: HackathonMode | null;
  deadline: string;
}

/** What the AI helpers can do for this person today */
export interface AiStatus {
  enabled: boolean;
  left: number;
}

export interface AiTask {
  title: string;
  weight: number;
  reason: string;
  // When in the hackathon it is due: 0 is kickoff, 1 the submission deadline
  at: number;
}

/** The parts of a project write-up that AI can draft; the team and links are never sent to it */
export interface AiWriteUp {
  inspiration: string;
  whatItDoes: string;
  howWeBuiltIt: string;
  challenges: string;
  accomplishments: string;
  whatsNext: string;
}

export interface AiQuestion {
  question: string;
  why: string;
  tip: string;
}

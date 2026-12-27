/*
 * What goes when a hackathon, a project or an account is deleted, beyond the document itself: comments, chat,
 * attached files (from Vercel Blob too) and Discover listings.
 */
import type { ObjectId } from 'mongodb';
import { del } from '@vercel/blob';
import { collections } from './db.js';
import { env } from './env.js';

/** Everything hanging off deleted hackathons or projects */
export async function deleteDataOf(parentIds: ObjectId[]) {
  if (!parentIds.length) return;
  const { comments, chatMessages, chatReads, files, events } = await collections();
  const parentId = { $in: parentIds };
  const urls = (await files.find({ parentId }, { projection: { url: 1 } }).toArray()).map((f) => f.url);
  await Promise.all([
    comments.deleteMany({ parentId }),
    chatMessages.deleteMany({ parentId }),
    chatReads.deleteMany({ parentId }),
    files.deleteMany({ parentId }),
    events.deleteMany({ hackathonId: parentId }),
  ]);
  await deleteBlobs(urls);
}

/** The comments and files of deleted tasks or cards */
export async function deleteItemData(parentId: ObjectId, itemIds: string[]) {
  if (!itemIds.length) return;
  const { comments, files } = await collections();
  const items = { parentId, itemId: { $in: itemIds } };
  const urls = (await files.find(items, { projection: { url: 1 } }).toArray()).map((f) => f.url);
  await Promise.all([comments.deleteMany(items), files.deleteMany(items)]);
  await deleteBlobs(urls);
}

async function deleteBlobs(urls: string[]) {
  if (!urls.length || !env.blobToken) return;
  await del(urls, { token: env.blobToken }).catch((err) =>
    console.error('Could not delete files from Blob:', err instanceof Error ? err.message : err)
  );
}

/**
 * A deleted account's traces on other people's teams. What they wrote (comments and chat) goes; files they attached
 * stay for the team, without their name
 */
export async function deleteTracesOf(userId: ObjectId) {
  const { comments, chatMessages, chatReads, files, events } = await collections();
  await Promise.all([
    comments.deleteMany({ authorId: userId }),
    chatMessages.deleteMany({ authorId: userId }),
    chatReads.deleteMany({ userId }),
    files.updateMany({ uploaderId: userId }, { $set: { uploaderName: 'Former teammate' } }),
    events.deleteMany({ listedBy: userId }),
    events.updateMany({}, { $pull: { followers: { userId }, reports: { userId }, addedBy: userId } }),
  ]);
}

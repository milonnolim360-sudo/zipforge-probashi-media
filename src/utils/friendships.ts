import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { getChatId } from './time';

export async function sendFriendRequest(requesterId: string, recipientId: string) {
  if (!requesterId || !recipientId || requesterId === recipientId) return;
  const friendshipId = getChatId(requesterId, recipientId);
  const [u1Id, u2Id] = requesterId <= recipientId ? [requesterId, recipientId] : [recipientId, requesterId];

  await setDoc(doc(db, 'friendships', friendshipId), {
    u1Id,
    u2Id,
    participants: [u1Id, u2Id],
    requesterId,
    recipientId,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function acceptFriendRequest(friendshipId: string) {
  await updateDoc(doc(db, 'friendships', friendshipId), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
}

export async function removeFriendship(friendshipId: string) {
  await deleteDoc(doc(db, 'friendships', friendshipId));
}

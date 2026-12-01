import type { Timestamp } from 'firebase/firestore';

export interface PublicUser {
  uid: string;
  displayName: string;
  photoURL: string;
  coverURL: string;
  bio: string;
  discoverable: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type MediaKind = 'none' | 'image' | 'video';

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  caption: string;
  mediaUrl: string;
  mediaType: MediaKind;
  visibility: 'public';
  likesCount: number;
  commentsCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  createdAt?: Timestamp;
}

export interface Story {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  visibility: 'public';
  createdAt?: Timestamp;
}

export interface ChatThread {
  id: string;
  p1Id: string;
  p2Id: string;
  participants: [string, string];
  p1Name: string;
  p1Photo: string;
  p2Name: string;
  p2Photo: string;
  lastMessage: string;
  lastSenderId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  recipientId: string;
  participants: [string, string];
  senderName: string;
  senderPhoto: string;
  text: string;
  mediaUrl: string;
  mediaType: MediaKind;
  createdAt?: Timestamp;
}

export interface Friendship {
  id: string;
  u1Id: string;
  u2Id: string;
  participants: [string, string];
  requesterId: string;
  recipientId: string;
  status: 'pending' | 'accepted';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CallType = 'audio' | 'video';

export interface CallSignal {
  type:
    | 'call:offer'
    | 'call:answer'
    | 'call:ice'
    | 'call:ringing'
    | 'call:reject'
    | 'call:end'
    | 'call:unavailable';
  callId: string;
  senderId?: string;
  recipientId: string;
  callType?: CallType;
  callerName?: string;
  callerPhoto?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  reason?: string;
}

export type NavTab = 'feed' | 'videos' | 'friends' | 'messenger' | 'profile';

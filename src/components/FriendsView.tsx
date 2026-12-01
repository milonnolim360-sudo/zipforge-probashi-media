import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  MessageCircle,
  Phone,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { CallType, Friendship, PublicUser } from '../types';
import { acceptFriendRequest, removeFriendship, sendFriendRequest } from '../utils/friendships';
import { getChatId } from '../utils/time';
import { Avatar } from './Avatar';

interface FriendsViewProps {
  currentUser: PublicUser;
  users: PublicUser[];
  friendships: Friendship[];
  onlineUsers: Set<string>;
  onOpenProfile: (uid: string) => void;
  onStartChat: (uid: string) => void;
  onStartCall: (user: PublicUser, callType: CallType) => void;
}

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentUser,
  users,
  friendships,
  onlineUsers,
  onOpenProfile,
  onStartChat,
  onStartCall,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const friendshipByPartner = useMemo(() => {
    const map = new Map<string, Friendship>();
    friendships.forEach((f) => {
      const partnerId = f.u1Id === currentUser.uid ? f.u2Id : f.u1Id;
      map.set(partnerId, f);
    });
    return map;
  }, [friendships, currentUser.uid]);

  const otherUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users
      .filter((u) => u.uid !== currentUser.uid)
      .filter((u) => !q || u.displayName.toLowerCase().includes(q));
  }, [users, currentUser.uid, searchQuery]);

  const incomingRequests = useMemo(
    () =>
      otherUsers.filter((u) => {
        const f = friendshipByPartner.get(u.uid);
        return f && f.status === 'pending' && f.recipientId === currentUser.uid;
      }),
    [otherUsers, friendshipByPartner, currentUser.uid]
  );

  const myFriends = useMemo(
    () =>
      otherUsers.filter((u) => {
        const f = friendshipByPartner.get(u.uid);
        return f && f.status === 'accepted';
      }),
    [otherUsers, friendshipByPartner]
  );

  const peopleSuggestions = useMemo(
    () =>
      otherUsers.filter((u) => {
        const f = friendshipByPartner.get(u.uid);
        return !f || (f.status === 'pending' && f.requesterId === currentUser.uid);
      }),
    [otherUsers, friendshipByPartner, currentUser.uid]
  );

  const runAction = async (key: string, action: () => Promise<void>) => {
    setErrorMsg(null);
    setBusyId(key);
    try {
      await action();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Friend action failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Search */}
      <div className="card-3d rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="btn-3d-primary w-9 h-9 rounded-xl flex items-center justify-center text-white">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                Friends
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {myFriends.length} {myFriends.length === 1 ? 'friend' : 'friends'} · {incomingRequests.length} pending requests
              </p>
            </div>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search people to add as friend..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/40"
          />
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
        )}
      </div>

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <div className="card-3d rounded-3xl p-4 sm:p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Friend Requests ({incomingRequests.length})
          </h2>
          <div className="space-y-2.5">
            {incomingRequests.map((member) => {
              const friendship = friendshipByPartner.get(member.uid)!;
              const isBusy = busyId === member.uid;
              return (
                <div
                  key={member.uid}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(member.uid)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <Avatar
                      src={member.photoURL}
                      name={member.displayName}
                      size="md"
                      online={onlineUsers.has(member.uid)}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {member.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Sent you a friend request
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runAction(member.uid, () => acceptFriendRequest(friendship.id))}
                      className="btn-3d-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white min-h-[40px]"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runAction(member.uid, () => removeFriendship(friendship.id))}
                      className="btn-3d-surface inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Your Friends */}
      <div className="card-3d rounded-3xl p-4 sm:p-5 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          Your Friends ({myFriends.length})
        </h2>
        {myFriends.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            No friends added yet. Send a friend request to connect!
          </p>
        ) : (
          <div className="space-y-2.5">
            {myFriends.map((member) => {
              const friendship = friendshipByPartner.get(member.uid)!;
              const isBusy = busyId === member.uid;
              const isOnline = onlineUsers.has(member.uid);
              return (
                <div
                  key={member.uid}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(member.uid)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <Avatar
                      src={member.photoURL}
                      name={member.displayName}
                      size="md"
                      online={isOnline}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {member.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <UserCheck className="w-3 h-3 text-emerald-600" />
                        <span>{isOnline ? 'Active now' : 'Friend'}</span>
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartCall(member, 'audio')}
                      aria-label={`Voice call ${member.displayName}`}
                      className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(member, 'video')}
                      aria-label={`Video call ${member.displayName}`}
                      className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#0866FF]"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartChat(member.uid)}
                      className="btn-3d-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white min-h-[40px]"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => runAction(member.uid, () => removeFriendship(friendship.id))}
                      aria-label="Unfriend"
                      title="Unfriend"
                      className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-red-600"
                    >
                      <UserMinus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* People / Add Friend */}
      <div className="card-3d rounded-3xl p-4 sm:p-5 space-y-3">
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          People You May Know
        </h2>
        {peopleSuggestions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            No other members found right now.
          </p>
        ) : (
          <div className="space-y-2.5">
            {peopleSuggestions.map((member) => {
              const friendship = friendshipByPartner.get(member.uid);
              const isSent = friendship?.status === 'pending';
              const isBusy = busyId === member.uid;
              const friendshipId = getChatId(currentUser.uid, member.uid);
              return (
                <div
                  key={member.uid}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(member.uid)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <Avatar
                      src={member.photoURL}
                      name={member.displayName}
                      size="md"
                      online={onlineUsers.has(member.uid)}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {member.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        {member.bio || (onlineUsers.has(member.uid) ? 'Active now' : 'Probashi Media member')}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {isSent ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => runAction(member.uid, () => removeFriendship(friendshipId))}
                        className="btn-3d-surface inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 min-h-[40px]"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-500" />
                        <span>Cancel Request</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          runAction(member.uid, () =>
                            sendFriendRequest(currentUser.uid, member.uid)
                          )
                        }
                        className="btn-3d-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white min-h-[40px]"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add Friend</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onStartChat(member.uid)}
                      aria-label={`Message ${member.displayName}`}
                      className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

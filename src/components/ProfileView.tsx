import React, { useEffect, useRef, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Camera,
  Check,
  Clock,
  Edit3,
  Link2,
  MessageCircle,
  Phone,
  UserCheck,
  UserMinus,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { uploadMediaFile } from '../services/mediaUpload';
import type { CallType, Friendship, Post, PublicUser } from '../types';
import { acceptFriendRequest, removeFriendship, sendFriendRequest } from '../utils/friendships';
import { clampStr, getChatId } from '../utils/time';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface ProfileViewProps {
  profileUser: PublicUser;
  currentUser: PublicUser;
  posts: Post[];
  friendships: Friendship[];
  onlineUsers: Set<string>;
  onStartChat: (uid: string) => void;
  onStartCall: (user: PublicUser, callType: CallType) => void;
  onSelectAuthor: (uid: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profileUser,
  currentUser,
  posts,
  friendships,
  onlineUsers,
  onStartChat,
  onStartCall,
  onSelectAuthor,
}) => {
  const isOwnProfile = profileUser.uid === currentUser.uid;
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profileUser.displayName);
  const [bio, setBio] = useState(profileUser.bio || '');
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<'photoURL' | 'coverURL' | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [linkCopied, setLinkCopied] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profileUser.displayName);
    setBio(profileUser.bio || '');
    setEditing(false);
    setErrorMsg(null);
    setStatusMsg(null);
  }, [profileUser.uid, profileUser.displayName, profileUser.bio]);

  const friendshipId = getChatId(currentUser.uid, profileUser.uid);
  const friendship = !isOwnProfile
    ? friendships.find((f) => f.id === friendshipId) || null
    : null;

  const profileUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/u/${profileUser.uid}` : `/u/${profileUser.uid}`;

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(profileUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const userPosts = posts.filter((p) => p.authorId === profileUser.uid);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = clampStr(displayName, 80);
    if (!cleanName || saving) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await updateDoc(doc(db, 'users_public', currentUser.uid), {
        displayName: cleanName,
        bio: clampStr(bio || '', 240),
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
      setStatusMsg('Profile updated.');
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.UPDATE, `users_public/${currentUser.uid}`);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'photoURL' | 'coverURL'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setUploadingField(field);
    setUploadProgress(0);
    try {
      const uploaded = await uploadMediaFile(file, setUploadProgress);
      if (uploaded.mediaType !== 'image') {
        setErrorMsg('Please select a photo file.');
        return;
      }
      await updateDoc(doc(db, 'users_public', currentUser.uid), {
        [field]: uploaded.url,
        updatedAt: serverTimestamp(),
      });
      setStatusMsg(field === 'photoURL' ? 'Profile photo updated.' : 'Cover photo updated.');
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.UPDATE, `users_public/${currentUser.uid}`);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload profile photo.');
    } finally {
      setUploadingField(null);
      setUploadProgress(0);
    }
  };

  const runFriendAction = async (action: () => Promise<void>) => {
    setFriendBusy(true);
    setErrorMsg(null);
    try {
      await action();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update friend status.');
    } finally {
      setFriendBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="card-3d rounded-3xl overflow-hidden">
        {/* 3D Cover Photo */}
        <div className="relative h-44 sm:h-56 bg-slate-200 dark:bg-slate-800">
          <img
            src={profileUser.coverURL || '/src/assets/images/default_cover_3d_1795709290228.jpg'}
            alt={`${profileUser.displayName} cover`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          {isOwnProfile && (
            <>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleImageUpload(e, 'coverURL')}
              />
              <button
                type="button"
                disabled={uploadingField !== null}
                onClick={() => coverInputRef.current?.click()}
                className="btn-3d-surface absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[40px]"
              >
                <Camera className="w-4 h-4" />
                <span>
                  {uploadingField === 'coverURL'
                    ? `Uploading ${uploadProgress}%`
                    : 'Edit Cover'}
                </span>
              </button>
            </>
          )}
        </div>

        {/* Profile Identity Row */}
        <div className="px-5 pb-6">
          <div className="relative -mt-12 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="relative">
                <Avatar
                  src={profileUser.photoURL}
                  name={profileUser.displayName}
                  size="xl"
                  online={onlineUsers.has(profileUser.uid)}
                />
                {isOwnProfile && (
                  <>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, 'photoURL')}
                    />
                    <button
                      type="button"
                      disabled={uploadingField !== null}
                      onClick={() => avatarInputRef.current?.click()}
                      aria-label="Update profile photo"
                      className="btn-3d-surface absolute bottom-0 right-0 w-9 h-9 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-100"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              <div className="pb-1">
                <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
                  {profileUser.displayName}
                </h1>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {userPosts.length} {userPosts.length === 1 ? 'post' : 'posts'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyProfileLink}
                className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 min-h-[44px] whitespace-nowrap"
              >
                {linkCopied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4 text-[#0866FF]" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              {isOwnProfile ? (
                <button
                  type="button"
                  onClick={() => {
                    setDisplayName(profileUser.displayName);
                    setBio(profileUser.bio || '');
                    setEditing((v) => !v);
                  }}
                  className="btn-3d-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white min-h-[44px] whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Edit Profile</span>
                </button>
              ) : (
                <>
                  {!friendship && (
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() =>
                        runFriendAction(() => sendFriendRequest(currentUser.uid, profileUser.uid))
                      }
                      className="btn-3d-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white min-h-[44px] whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add Friend</span>
                    </button>
                  )}
                  {friendship?.status === 'pending' && friendship.requesterId === currentUser.uid && (
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => runFriendAction(() => removeFriendship(friendship.id))}
                      className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 min-h-[44px] whitespace-nowrap"
                    >
                      <Clock className="w-4 h-4 text-amber-500" />
                      <span>Request Sent</span>
                    </button>
                  )}
                  {friendship?.status === 'pending' && friendship.recipientId === currentUser.uid && (
                    <>
                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => runFriendAction(() => acceptFriendRequest(friendship.id))}
                        className="btn-3d-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white min-h-[44px] whitespace-nowrap"
                      >
                        <Check className="w-4 h-4" />
                        <span>Accept Friend</span>
                      </button>
                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => runFriendAction(() => removeFriendship(friendship.id))}
                        className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px]"
                      >
                        <X className="w-4 h-4" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}
                  {friendship?.status === 'accepted' && (
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => runFriendAction(() => removeFriendship(friendship.id))}
                      title="Click to unfriend"
                      className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 min-h-[44px] whitespace-nowrap"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Friends</span>
                      <UserMinus className="w-3.5 h-3.5 text-slate-400 ml-1" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onStartChat(profileUser.uid)}
                    className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 min-h-[44px] whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 text-[#0866FF]" />
                    <span>Message</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(profileUser, 'audio')}
                    aria-label="Audio call"
                    className="btn-3d-surface min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(profileUser, 'video')}
                    aria-label="Video call"
                    className="btn-3d-surface min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#0866FF]"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {uploadingField === 'photoURL' && (
            <p className="mt-3 text-xs font-semibold text-[#0866FF] tabular-nums">
              Uploading profile photo... {uploadProgress}%
            </p>
          )}
          {statusMsg && (
            <p className="mt-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="mt-3 text-xs font-semibold text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}

          <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            <Link2 className="w-3.5 h-3.5 shrink-0 text-[#0866FF]" />
            <a
              href={profileUrl}
              className="truncate hover:underline text-slate-600 dark:text-slate-300"
            >
              {profileUrl}
            </a>
          </div>

          {profileUser.bio && !editing && (
            <p className="mt-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {profileUser.bio}
            </p>
          )}

          {editing && (
            <form onSubmit={handleSaveProfile} className="mt-5 space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Bio
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Tell people a bit about yourself..."
                  className="w-full rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving || !displayName.trim()}
                  className="btn-3d-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold text-white min-h-[44px]"
                >
                  <Check className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="btn-3d-surface inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px]"
                >
                  <X className="w-4 h-4" />
                  <span>Cancel</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* User's Posts */}
      <div className="space-y-4">
        {userPosts.length === 0 ? (
          <div className="card-3d rounded-3xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No posts shared yet.
          </div>
        ) : (
          userPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              isAuthorOnline={onlineUsers.has(post.authorId)}
              onSelectAuthor={onSelectAuthor}
            />
          ))
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CloudUpload,
  Image as ImageIcon,
  MessageCircle,
  Phone,
  Search,
  Send,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { uploadMediaFile, uploadToGofile } from '../services/mediaUpload';
import type { CallType, ChatMessage, ChatThread, PublicUser } from '../types';
import { clampStr, formatRelativeTime, getChatId } from '../utils/time';
import { Avatar } from './Avatar';
import { LinkifiedText } from './LinkifiedText';

interface MessengerViewProps {
  currentUser: PublicUser;
  users: PublicUser[];
  chats: ChatThread[];
  onlineUsers: Set<string>;
  typingByChat: Record<string, boolean>;
  sendTyping: (chatId: string, recipientId: string, isTyping: boolean) => void;
  onStartCall: (user: PublicUser, callType: CallType) => void;
  initialPartnerId?: string | null;
}

export const MessengerView: React.FC<MessengerViewProps> = ({
  currentUser,
  users,
  chats,
  onlineUsers,
  typingByChat,
  sendTyping,
  onStartCall,
  initialPartnerId,
}) => {
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(
    initialPartnerId || null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [pendingMedia, setPendingMedia] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const gofileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [uploadingGofile, setUploadingGofile] = useState(false);

  useEffect(() => {
    if (initialPartnerId) {
      setSelectedPartnerId(initialPartnerId);
    }
  }, [initialPartnerId]);

  const usersById = useMemo(() => {
    const map = new Map<string, PublicUser>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  const chatsByPartner = useMemo(() => {
    const map = new Map<string, ChatThread>();
    chats.forEach((chat) => {
      const partnerId =
        chat.p1Id === currentUser.uid && chat.p2Id === currentUser.uid
          ? currentUser.uid
          : chat.p1Id === currentUser.uid
            ? chat.p2Id
            : chat.p1Id;
      map.set(partnerId, chat);
    });
    return map;
  }, [chats, currentUser.uid]);

  const contactList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (!q) return true;
      return u.displayName.toLowerCase().includes(q);
    });
    return [...list].sort((a, b) => {
      const chatA = chatsByPartner.get(a.uid)?.updatedAt?.toMillis?.() ?? 0;
      const chatB = chatsByPartner.get(b.uid)?.updatedAt?.toMillis?.() ?? 0;
      if (chatA !== chatB) return chatB - chatA;
      const onlineA = onlineUsers.has(a.uid) ? 1 : 0;
      const onlineB = onlineUsers.has(b.uid) ? 1 : 0;
      if (onlineA !== onlineB) return onlineB - onlineA;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [users, searchQuery, chatsByPartner, onlineUsers]);

  const activePartner = selectedPartnerId ? usersById.get(selectedPartnerId) || null : null;
  const activeChatId = activePartner ? getChatId(currentUser.uid, activePartner.uid) : null;

  // Subscribe to real-time messages for the selected conversation
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }

    const q = query(
      collection(db, 'chats', activeChatId, 'messages'),
      where('participants', 'array-contains', currentUser.uid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: ChatMessage[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
        setMessages(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `chats/${activeChatId}/messages`);
      }
    );

    return unsub;
  }, [activeChatId, currentUser.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChatId]);

  const handleTypingChange = (val: string) => {
    setText(val);
    if (!activeChatId || !activePartner) return;
    sendTyping(activeChatId, activePartner.uid, val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      sendTyping(activeChatId, activePartner.uid, false);
    }, 2000);
  };

  const handleSelectMedia = (e: React.ChangeEvent<HTMLInputElement>, expected: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (pendingMedia) URL.revokeObjectURL(pendingMedia.previewUrl);
    setPendingMedia({
      file,
      previewUrl: URL.createObjectURL(file),
      mediaType: expected,
    });
  };

  const clearPendingMedia = () => {
    if (pendingMedia) {
      URL.revokeObjectURL(pendingMedia.previewUrl);
      setPendingMedia(null);
    }
  };

  const handleGofileChatUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePartner || !activeChatId) return;

    setErrorMsg(null);
    setUploadingGofile(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadToGofile(file, setUploadProgress);
      const gofileMsg = `${uploaded.fileName}: ${uploaded.downloadPage}`;
      setText((prev) => (prev.trim() ? `${prev.trim()}\n${gofileMsg}` : gofileMsg));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GoFile upload failed.');
    } finally {
      setUploadingGofile(false);
      setUploadProgress(0);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartner || !activeChatId || sending) return;
    const cleanText = clampStr(text, 2000);
    if (!cleanText && !pendingMedia) return;

    setErrorMsg(null);
    setSending(true);
    setUploadProgress(0);
    sendTyping(activeChatId, activePartner.uid, false);

    try {
      let mediaUrl = '';
      let mediaType: 'none' | 'image' | 'video' = 'none';

      if (pendingMedia) {
        const uploaded = await uploadMediaFile(pendingMedia.file, setUploadProgress);
        mediaUrl = uploaded.url;
        mediaType = uploaded.mediaType;
      }

      const p1 = currentUser.uid <= activePartner.uid ? currentUser : activePartner;
      const p2 = currentUser.uid <= activePartner.uid ? activePartner : currentUser;
      const participants: [string, string] = [p1.uid, p2.uid];

      const chatRef = doc(db, 'chats', activeChatId);
      const chatSnap = await getDoc(chatRef);

      const previewMsg =
        cleanText || (mediaType === 'video' ? 'Sent a video' : 'Sent a photo');

      if (!chatSnap.exists()) {
        await setDoc(chatRef, {
          p1Id: p1.uid,
          p2Id: p2.uid,
          participants,
          p1Name: clampStr(p1.displayName, 80) || 'Member',
          p1Photo: clampStr(p1.photoURL, 500),
          p2Name: clampStr(p2.displayName, 80) || 'Member',
          p2Photo: clampStr(p2.photoURL, 500),
          lastMessage: clampStr(previewMsg, 500),
          lastSenderId: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const batch = writeBatch(db);
      const msgRef = doc(collection(db, 'chats', activeChatId, 'messages'));
      batch.set(msgRef, {
        chatId: activeChatId,
        senderId: currentUser.uid,
        recipientId: activePartner.uid,
        participants,
        senderName: clampStr(currentUser.displayName, 80) || 'Member',
        senderPhoto: clampStr(currentUser.photoURL, 500),
        text: cleanText,
        mediaUrl,
        mediaType,
        createdAt: serverTimestamp(),
      });

      batch.update(chatRef, {
        lastMessage: clampStr(previewMsg, 500),
        lastSenderId: currentUser.uid,
        p1Name: clampStr(p1.displayName, 80) || 'Member',
        p1Photo: clampStr(p1.photoURL, 500),
        p2Name: clampStr(p2.displayName, 80) || 'Member',
        p2Photo: clampStr(p2.photoURL, 500),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setText('');
      clearPendingMedia();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, `chats/${activeChatId}/messages`);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
      setUploadProgress(0);
    }
  };

  return (
    <div className="card-3d rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] h-[calc(100vh-150px)] min-h-[540px]">
      {/* Thread / Contact List */}
      <aside
        className={`border-r border-slate-200/70 dark:border-slate-800 flex flex-col ${
          activePartner ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Messenger
            </h2>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {onlineUsers.size} active
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/40"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
          {contactList.map((member) => {
            const thread = chatsByPartner.get(member.uid);
            const isSelected = selectedPartnerId === member.uid;
            const isOnline = onlineUsers.has(member.uid);
            const isSelf = member.uid === currentUser.uid;
            return (
              <button
                key={member.uid}
                type="button"
                onClick={() => setSelectedPartnerId(member.uid)}
                className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors min-h-[64px] ${
                  isSelected
                    ? 'bg-[#0866FF]/10 dark:bg-[#0866FF]/20'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <Avatar src={member.photoURL} name={member.displayName} size="md" online={isOnline} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {isSelf ? `${member.displayName} (You)` : member.displayName}
                    </p>
                    {thread?.updatedAt && (
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {formatRelativeTime(thread.updatedAt)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {thread?.lastMessage || (isOnline ? 'Active now' : 'Tap to start chatting')}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Conversation Panel */}
      <section className={`flex flex-col min-h-0 ${!activePartner ? 'hidden md:flex' : 'flex'}`}>
        {!activePartner ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="btn-3d-primary w-14 h-14 rounded-2xl flex items-center justify-center text-white">
              <MessageCircle className="w-7 h-7" />
            </div>
            <h3 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
              Select a conversation
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-xs">
              Choose anyone from your community list to send live messages, photos, and videos.
            </p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="px-4 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedPartnerId(null)}
                aria-label="Back to chats"
                className="md:hidden min-h-[44px] min-w-[44px] rounded-xl btn-3d-surface flex items-center justify-center text-slate-700 dark:text-slate-200"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <Avatar
                src={activePartner.photoURL}
                name={activePartner.displayName}
                size="md"
                online={onlineUsers.has(activePartner.uid)}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {activePartner.uid === currentUser.uid
                    ? `${activePartner.displayName} (Saved Notes)`
                    : activePartner.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeChatId && typingByChat[activeChatId]
                    ? 'Typing...'
                    : onlineUsers.has(activePartner.uid)
                      ? 'Active now'
                      : 'Messenger'}
                </p>
              </div>
              {activePartner.uid !== currentUser.uid && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartCall(activePartner, 'audio')}
                    aria-label="Audio call"
                    title="Voice Call"
                    className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(activePartner, 'video')}
                    aria-label="Video call"
                    title="Video Call"
                    className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#0866FF]"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/30">
              {messages.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  Start the conversation with {activePartner.displayName}.
                </div>
              )}

              {messages.map((msg) => {
                const isMine = msg.senderId === currentUser.uid;
                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.18 }}
                    className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isMine && (
                      <Avatar src={msg.senderPhoto} name={msg.senderName} size="xs" />
                    )}
                    <div
                      className={`max-w-[78%] sm:max-w-[68%] rounded-2xl overflow-hidden ${
                        isMine ? 'bubble-3d-out text-white' : 'bubble-3d-in text-slate-900 dark:text-white'
                      }`}
                    >
                      {msg.mediaType === 'image' && msg.mediaUrl && (
                        <img
                          src={msg.mediaUrl}
                          alt="Chat attachment"
                          referrerPolicy="no-referrer"
                          className="max-h-72 w-full object-cover"
                        />
                      )}
                      {msg.mediaType === 'video' && msg.mediaUrl && (
                        <video
                          src={msg.mediaUrl}
                          controls
                          playsInline
                          className="max-h-72 w-full bg-black"
                        />
                      )}
                      {msg.text && (
                        <p className="px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words">
                          <LinkifiedText
                            text={msg.text}
                            linkClassName={
                              isMine
                                ? 'underline font-semibold text-white break-all hover:opacity-85'
                                : 'underline font-semibold text-[#0866FF] break-all hover:opacity-85'
                            }
                          />
                        </p>
                      )}
                      <div
                        className={`px-3.5 pb-1.5 text-[10px] tabular-nums ${
                          isMine ? 'text-white/75 text-right' : 'text-slate-400'
                        }`}
                      >
                        {formatRelativeTime(msg.createdAt)}
                      </div>
                    </div>
                  </motion.div>
                );
              })}

              {activeChatId && typingByChat[activeChatId] && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Avatar src={activePartner.photoURL} name={activePartner.displayName} size="xs" />
                  <span className="bubble-3d-in px-3 py-1.5 rounded-2xl">Typing...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Pending Media Preview */}
            {pendingMedia && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {pendingMedia.mediaType === 'video' ? (
                    <video src={pendingMedia.previewUrl} className="w-14 h-14 rounded-xl object-cover bg-black" />
                  ) : (
                    <img src={pendingMedia.previewUrl} alt="Attachment" className="w-14 h-14 rounded-xl object-cover" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {pendingMedia.file.name}
                    </p>
                    {sending && (
                      <p className="text-[11px] text-[#0866FF] tabular-nums">
                        Uploading {uploadProgress}%
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearPendingMedia}
                  aria-label="Remove media"
                  className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {uploadingGofile && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-xs font-medium text-[#0866FF] tabular-nums">
                Uploading to GoFile... {uploadProgress}%
              </div>
            )}

            {errorMsg && (
              <p className="px-4 py-1.5 text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
            )}

            {/* Chat Input Bar */}
            <form
              onSubmit={handleSendMessage}
              className="p-3 border-t border-slate-200/70 dark:border-slate-800 flex items-center gap-2"
            >
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleSelectMedia(e, 'image')}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => handleSelectMedia(e, 'video')}
              />
              <input
                ref={gofileInputRef}
                type="file"
                className="hidden"
                onChange={handleGofileChatUpload}
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={sending || uploadingGofile}
                aria-label="Send photo"
                className="btn-3d-surface min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                disabled={sending || uploadingGofile}
                aria-label="Send video"
                className="btn-3d-surface min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0"
              >
                <Video className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => gofileInputRef.current?.click()}
                disabled={sending || uploadingGofile}
                aria-label="Share GoFile link"
                title="Upload to GoFile"
                className="btn-3d-surface min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#0866FF] shrink-0"
              >
                <CloudUpload className="w-4 h-4" />
              </button>

              <input
                type="text"
                maxLength={2000}
                value={text}
                onChange={(e) => handleTypingChange(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/40"
              />

              <button
                type="submit"
                disabled={sending || uploadingGofile || (!text.trim() && !pendingMedia)}
                aria-label="Send message"
                className="btn-3d-primary min-h-[44px] min-w-[44px] rounded-xl text-white flex items-center justify-center disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { MessageCircle, Send, ThumbsUp, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Post, PostComment, PublicUser } from '../types';
import { clampStr, formatRelativeTime } from '../utils/time';
import { Avatar } from './Avatar';
import { LinkifiedText } from './LinkifiedText';

interface PostCardProps {
  post: Post;
  currentUser: PublicUser;
  isAuthorOnline?: boolean;
  onSelectAuthor: (uid: string) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  isAuthorOnline,
  onSelectAuthor,
}) => {
  const [liked, setLiked] = useState(false);
  const [liking, setLiking] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Listen to whether current user liked this post
  useEffect(() => {
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
    const unsub = onSnapshot(
      likeRef,
      (snap) => {
        setLiked(snap.exists());
      },
      (err) => handleFirestoreError(err, OperationType.GET, `posts/${post.id}/likes/${currentUser.uid}`)
    );
    return unsub;
  }, [post.id, currentUser.uid]);

  // Listen to comments only when comments drawer is expanded
  useEffect(() => {
    if (!showComments) return;
    const commentsRef = collection(db, 'posts', post.id, 'comments');
    const unsub = onSnapshot(
      commentsRef,
      (snap) => {
        const items: PostComment[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PostComment, 'id'>),
        }));
        items.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
        setComments(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `posts/${post.id}/comments`)
    );
    return unsub;
  }, [post.id, showComments]);

  const handleToggleLike = async () => {
    if (liking) return;
    setLiking(true);
    try {
      const batch = writeBatch(db);
      const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
      const postRef = doc(db, 'posts', post.id);

      if (liked) {
        batch.delete(likeRef);
        batch.update(postRef, {
          likesCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          userId: currentUser.uid,
          postId: post.id,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likesCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/likes`);
    } finally {
      setLiking(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = clampStr(commentText, 1000);
    if (!cleanText || submittingComment) return;

    setSubmittingComment(true);
    try {
      const batch = writeBatch(db);
      const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
      const postRef = doc(db, 'posts', post.id);

      batch.set(commentRef, {
        postId: post.id,
        authorId: currentUser.uid,
        authorName: clampStr(currentUser.displayName, 80) || 'Member',
        authorPhoto: clampStr(currentUser.photoURL, 500),
        text: cleanText,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/comments`);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeletePost = async () => {
    try {
      await deleteDoc(doc(db, 'posts', post.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="card-3d rounded-3xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 pt-4 pb-3 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onSelectAuthor(post.authorId)}
          className="flex items-center gap-3 text-left min-w-0 min-h-[44px]"
        >
          <Avatar
            src={post.authorPhoto}
            name={post.authorName}
            size="md"
            online={isAuthorOnline}
          />
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate hover:underline">
              {post.authorName}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{formatRelativeTime(post.createdAt)}</span>
              <span aria-hidden="true">·</span>
              <span>Public</span>
            </div>
          </div>
        </button>

        {post.authorId === currentUser.uid && (
          <button
            type="button"
            onClick={handleDeletePost}
            aria-label="Delete post"
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center transition-colors shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Caption */}
      {post.caption && (
        <p className="px-4 sm:px-5 pb-3 text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
          <LinkifiedText
            text={post.caption}
            linkClassName="text-[#0866FF] underline font-semibold break-all hover:opacity-80"
          />
        </p>
      )}

      {/* Uploaded Media */}
      {post.mediaType === 'image' && post.mediaUrl && (
        <div className="bg-slate-950/5 dark:bg-black/40 border-y border-slate-200/60 dark:border-slate-800">
          <img
            src={post.mediaUrl}
            alt={post.caption || `Photo by ${post.authorName}`}
            referrerPolicy="no-referrer"
            className="w-full max-h-[520px] object-contain mx-auto"
          />
        </div>
      )}

      {post.mediaType === 'video' && post.mediaUrl && (
        <div className="bg-black border-y border-slate-200/60 dark:border-slate-800">
          <video
            src={post.mediaUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[520px] object-contain mx-auto"
          />
        </div>
      )}

      {/* Unboxed Counts Row */}
      <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        <span>
          {post.likesCount} {post.likesCount === 1 ? 'Like' : 'Likes'}
        </span>
        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="hover:underline min-h-[32px] flex items-center"
        >
          {post.commentsCount} {post.commentsCount === 1 ? 'Comment' : 'Comments'}
        </button>
      </div>

      {/* 3D Action Buttons */}
      <div className="px-4 sm:px-5 py-2.5 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-2 gap-3">
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          disabled={liking}
          onClick={handleToggleLike}
          className={`min-h-[44px] rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
            liked
              ? 'btn-3d-primary text-white'
              : 'btn-3d-surface text-slate-700 dark:text-slate-200'
          }`}
        >
          <motion.span
            animate={liked ? { scale: [1, 1.35, 1], rotate: [0, -14, 0] } : { scale: 1 }}
            transition={{ duration: 0.3 }}
          >
            <ThumbsUp className="w-4 h-4" />
          </motion.span>
          <span>{liked ? 'Liked' : 'Like'}</span>
        </motion.button>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="btn-3d-surface min-h-[44px] rounded-xl flex items-center justify-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Comment</span>
        </button>
      </div>

      {/* Expandable Comments Section */}
      <AnimatePresence>
        {showComments && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden border-t border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50"
          >
            <div className="p-4 sm:p-5 space-y-3">
              <form onSubmit={handleAddComment} className="flex items-center gap-2.5">
                <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="sm" />
                <input
                  type="text"
                  maxLength={1000}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 min-h-[44px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/40"
                />
                <button
                  type="submit"
                  disabled={submittingComment || !commentText.trim()}
                  aria-label="Send comment"
                  className="btn-3d-primary min-h-[44px] min-w-[44px] rounded-xl text-white flex items-center justify-center disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>

              {comments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                  No comments yet. Be the first to reply.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {comments.map((comment) => (
                    <div key={comment.id} className="flex items-start gap-2.5">
                      <Avatar
                        src={comment.authorPhoto}
                        name={comment.authorName}
                        size="xs"
                        className="mt-1"
                      />
                      <div className="bubble-3d-in rounded-2xl px-3.5 py-2 max-w-[85%]">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {comment.authorName}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {formatRelativeTime(comment.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-200 break-words">
                          {comment.text}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.article>
  );
};

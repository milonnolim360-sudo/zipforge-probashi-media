import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { Plus, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { uploadMediaFile } from '../services/mediaUpload';
import type { PublicUser, Story } from '../types';
import { clampStr, formatRelativeTime } from '../utils/time';
import { Avatar } from './Avatar';

interface StoryBarProps {
  currentUser: PublicUser;
  stories: Story[];
}

export const StoryBar: React.FC<StoryBarProps> = ({ currentUser, stories }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeStory, setActiveStory] = useState<Story | null>(null);

  const handleStoryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadMediaFile(file, setUploadProgress);
      await addDoc(collection(db, 'stories'), {
        authorId: currentUser.uid,
        authorName: clampStr(currentUser.displayName, 80) || 'Member',
        authorPhoto: clampStr(currentUser.photoURL, 500),
        mediaUrl: uploaded.url,
        mediaType: uploaded.mediaType,
        caption: '',
        visibility: 'public',
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.CREATE, 'stories');
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not publish story.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDeleteStory = async (story: Story) => {
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      setActiveStory(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stories/${story.id}`);
    }
  };

  return (
    <section className="space-y-2">
      {errorMsg && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="flex items-stretch gap-3 overflow-x-auto pb-2 snap-x">
        {/* Create Story 3D Card */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={handleStoryFile}
        />
        <motion.button
          type="button"
          whileHover={{ y: -3, scale: 1.015 }}
          whileTap={{ scale: 0.97 }}
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="card-3d snap-start relative shrink-0 w-28 sm:w-32 h-48 rounded-2xl overflow-hidden flex flex-col justify-between text-left group min-w-[112px]"
        >
          <div className="h-32 w-full overflow-hidden bg-slate-200 dark:bg-slate-800">
            {currentUser.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={currentUser.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#257bff] to-[#0648b8]" />
            )}
          </div>
          <div className="relative flex-1 bg-white dark:bg-slate-900 flex flex-col items-center justify-end pb-2.5 px-2">
            <div className="btn-3d-primary -mt-7 w-9 h-9 rounded-full flex items-center justify-center text-white ring-4 ring-white dark:ring-slate-900">
              <Plus className="w-5 h-5" />
            </div>
            <span className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-white text-center">
              {uploading ? `${uploadProgress}%` : 'Add Story'}
            </span>
          </div>
        </motion.button>

        {/* Live Stories */}
        {stories.map((story, idx) => (
          <motion.button
            key={story.id}
            type="button"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.04, duration: 0.25 }}
            whileHover={{ y: -3, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setActiveStory(story)}
            className="card-3d snap-start relative shrink-0 w-28 sm:w-32 h-48 rounded-2xl overflow-hidden text-left group"
          >
            {story.mediaType === 'video' ? (
              <video
                src={story.mediaUrl}
                muted
                playsInline
                preload="metadata"
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={story.mediaUrl}
                alt={`${story.authorName} story`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/25" />
            <div className="absolute top-2.5 left-2.5 rounded-full p-0.5 bg-gradient-to-tr from-[#0866FF] to-sky-400 shadow">
              <Avatar src={story.authorPhoto} name={story.authorName} size="sm" />
            </div>
            <div className="absolute bottom-2.5 left-2.5 right-2.5">
              <p className="text-xs font-semibold text-white truncate">
                {story.authorName}
              </p>
            </div>
          </motion.button>
        ))}
      </div>

      {/* 3D Story Viewer Modal */}
      <AnimatePresence>
        {activeStory && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setActiveStory(null)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 26 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md h-[80vh] max-h-[680px] rounded-3xl overflow-hidden bg-slate-950 shadow-2xl border border-white/15 flex flex-col"
            >
              <div className="absolute top-0 left-0 right-0 z-10 p-4 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar src={activeStory.authorPhoto} name={activeStory.authorName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {activeStory.authorName}
                    </p>
                    <p className="text-xs text-white/75">
                      {formatRelativeTime(activeStory.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeStory.authorId === currentUser.uid && (
                    <button
                      type="button"
                      onClick={() => handleDeleteStory(activeStory)}
                      aria-label="Delete story"
                      className="min-h-[44px] min-w-[44px] rounded-full bg-black/40 hover:bg-red-600/80 text-white flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveStory(null)}
                    aria-label="Close story"
                    className="min-h-[44px] min-w-[44px] rounded-full bg-black/40 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 flex items-center justify-center bg-black">
                {activeStory.mediaType === 'video' ? (
                  <video
                    src={activeStory.mediaUrl}
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    src={activeStory.mediaUrl}
                    alt={activeStory.authorName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};

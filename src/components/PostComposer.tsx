import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Check, CloudUpload, Copy, ExternalLink, Image as ImageIcon, Send, Video, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { uploadMediaFile, uploadToGofile, type GofileUploadResult } from '../services/mediaUpload';
import type { PublicUser } from '../types';
import { clampStr } from '../utils/time';
import { Avatar } from './Avatar';

interface PostComposerProps {
  currentUser: PublicUser;
}

export const PostComposer: React.FC<PostComposerProps> = ({ currentUser }) => {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const gofileInputRef = useRef<HTMLInputElement>(null);

  const [caption, setCaption] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewType, setPreviewType] = useState<'image' | 'video' | null>(null);
  const [gofileResult, setGofileResult] = useState<GofileUploadResult | null>(null);
  const [uploadingGofile, setUploadingGofile] = useState(false);
  const [gofileCopied, setGofileCopied] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clearMedia = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setPreviewType(null);
  };

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>, expected: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    clearMedia();
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setPreviewType(expected);
  };

  const handleGofileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setUploadingGofile(true);
    setUploadProgress(0);
    try {
      const res = await uploadToGofile(file, setUploadProgress);
      setGofileResult(res);
      setCaption((prev) => {
        const trimmed = prev.trim();
        return trimmed ? `${trimmed}\n${res.downloadPage}` : res.downloadPage;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GoFile upload failed.');
    } finally {
      setUploadingGofile(false);
      setUploadProgress(0);
    }
  };

  const handleCopyGofile = async () => {
    if (!gofileResult) return;
    try {
      await navigator.clipboard.writeText(gofileResult.downloadPage);
      setGofileCopied(true);
      setTimeout(() => setGofileCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCaption = clampStr(caption, 2000);
    if (!cleanCaption && !selectedFile) {
      setErrorMsg('Write something or attach a photo, video, or GoFile link to post.');
      return;
    }

    setErrorMsg(null);
    setPublishing(true);
    setUploadProgress(0);

    try {
      let mediaUrl = '';
      let mediaType: 'none' | 'image' | 'video' = 'none';

      if (selectedFile) {
        const uploaded = await uploadMediaFile(selectedFile, setUploadProgress);
        mediaUrl = uploaded.url;
        mediaType = uploaded.mediaType;
      }

      await addDoc(collection(db, 'posts'), {
        authorId: currentUser.uid,
        authorName: clampStr(currentUser.displayName, 80) || 'Member',
        authorPhoto: clampStr(currentUser.photoURL, 500),
        caption: cleanCaption,
        mediaUrl,
        mediaType,
        visibility: 'public',
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setCaption('');
      setGofileResult(null);
      clearMedia();
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.CREATE, 'posts');
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to publish post.');
    } finally {
      setPublishing(false);
      setUploadProgress(0);
    }
  };

  return (
    <motion.form
      onSubmit={handlePublish}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="card-3d rounded-3xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-start gap-3">
        <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
        <textarea
          rows={2}
          maxLength={2000}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder={`What's on your mind, ${currentUser.displayName.split(' ')[0]}?`}
          className="w-full resize-none rounded-2xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 px-4 py-3 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0866FF]/40 transition"
        />
      </div>

      {previewUrl && previewType && (
        <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={clearMedia}
            aria-label="Remove attachment"
            className="absolute top-3 right-3 z-10 min-h-[40px] min-w-[40px] rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
          {previewType === 'video' ? (
            <video src={previewUrl} controls className="w-full max-h-80 object-contain bg-black" />
          ) : (
            <img src={previewUrl} alt="Post preview" className="w-full max-h-80 object-contain bg-slate-900" />
          )}
        </div>
      )}

      {gofileResult && (
        <div className="rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
              GoFile Ready: {gofileResult.fileName}
            </p>
            <a
              href={gofileResult.downloadPage}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-[#0866FF] hover:underline break-all"
            >
              {gofileResult.downloadPage}
            </a>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyGofile}
              className="btn-3d-surface min-h-[36px] px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {gofileCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{gofileCopied ? 'Copied' : 'Copy'}</span>
            </button>
            <a
              href={gofileResult.downloadPage}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-surface min-h-[36px] px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-[#0866FF]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open</span>
            </a>
          </div>
        </div>
      )}

      {((publishing && selectedFile) || uploadingGofile) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
            <span>{uploadingGofile ? 'Uploading to GoFile...' : 'Uploading media...'}</span>
            <span>{uploadProgress}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0866FF] transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleSelectFile(e, 'image')}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => handleSelectFile(e, 'video')}
          />
          <input
            ref={gofileInputRef}
            type="file"
            className="hidden"
            onChange={handleGofileSelect}
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={publishing || uploadingGofile}
            className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px] whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={() => videoInputRef.current?.click()}
            disabled={publishing || uploadingGofile}
            className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px] whitespace-nowrap"
          >
            <Video className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span>Short Video</span>
          </button>
          <button
            type="button"
            onClick={() => gofileInputRef.current?.click()}
            disabled={publishing || uploadingGofile}
            className="btn-3d-surface inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 min-h-[44px] whitespace-nowrap"
          >
            <CloudUpload className="w-4 h-4 text-[#0866FF]" />
            <span>GoFile Link</span>
          </button>
        </div>

        <button
          type="submit"
          disabled={publishing || uploadingGofile || (!caption.trim() && !selectedFile)}
          className="btn-3d-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2 text-sm font-bold text-white min-h-[44px] disabled:opacity-50 whitespace-nowrap"
        >
          <Send className="w-4 h-4" />
          <span>{publishing ? 'Posting...' : 'Post'}</span>
        </button>
      </div>
    </motion.form>
  );
};

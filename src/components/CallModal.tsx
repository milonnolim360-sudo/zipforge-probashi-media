import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react';
import type { CallType, PublicUser } from '../types';
import { Avatar } from './Avatar';

export type CallPhase = 'outgoing' | 'ringing' | 'incoming' | 'connected' | 'ended';

export interface ActiveCallSession {
  callId: string;
  peer: PublicUser;
  callType: CallType;
  phase: CallPhase;
  statusText?: string;
}

interface CallModalProps {
  session: ActiveCallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}

export const CallModal: React.FC<CallModalProps> = ({
  session,
  localStream,
  remoteStream,
  muted,
  cameraOff,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleCamera,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream || null;
    }
  }, [localStream, session?.callId, session?.phase]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream || null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream || null;
    }
  }, [remoteStream, session?.callId, session?.phase]);

  useEffect(() => {
    if (session?.phase !== 'connected') {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.phase]);

  // Subtle Web Audio ringtone for incoming / ringing calls
  useEffect(() => {
    if (!session || (session.phase !== 'incoming' && session.phase !== 'ringing')) {
      return;
    }
    let ctx: AudioContext | null = null;
    let ringTimer: ReturnType<typeof setInterval> | null = null;

    const playTone = () => {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = ctx || new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(session.phase === 'incoming' ? 520 : 440, ctx.currentTime);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.45);
      } catch {
        // Autoplay restriction ignored cleanly
      }
    };

    playTone();
    ringTimer = setInterval(playTone, 2200);

    return () => {
      if (ringTimer) clearInterval(ringTimer);
      ctx?.close().catch(() => {});
    };
  }, [session?.callId, session?.phase]);

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const phaseLabel = () => {
    if (!session) return '';
    if (session.statusText) return session.statusText;
    switch (session.phase) {
      case 'outgoing':
        return 'Calling...';
      case 'ringing':
        return 'Ringing...';
      case 'incoming':
        return session.callType === 'video' ? 'Incoming video call...' : 'Incoming voice call...';
      case 'connected':
        return formatTimer(elapsedSeconds);
      case 'ended':
        return 'Call ended';
    }
  };

  return (
    <AnimatePresence>
      {session && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-lg flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ scale: 0.94, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0 }}
            className="relative w-full max-w-md h-[82vh] max-h-[680px] rounded-3xl overflow-hidden bg-gradient-to-b from-slate-900 via-slate-950 to-black border border-white/15 shadow-2xl flex flex-col justify-between text-white"
          >
            {/* Hidden audio element ensures voice plays even when video is off */}
            <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

            {/* Remote Video Layer */}
            {session.callType === 'video' && remoteStream && session.phase === 'connected' && (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}

            {/* Local Picture-in-Picture Preview */}
            {session.callType === 'video' && localStream && !cameraOff && (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="absolute top-4 right-4 z-20 w-28 h-40 rounded-2xl object-cover border-2 border-white/30 shadow-xl bg-black"
              />
            )}

            {/* Top / Center Caller Identity */}
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 text-center bg-gradient-to-b from-black/45 via-transparent to-black/60">
              {(session.callType === 'audio' || session.phase !== 'connected' || !remoteStream) && (
                <div className="relative mb-5">
                  {(session.phase === 'incoming' || session.phase === 'ringing' || session.phase === 'outgoing') && (
                    <span className="absolute -inset-3 rounded-full bg-[#0866FF]/35 animate-ping" />
                  )}
                  <Avatar
                    src={session.peer.photoURL}
                    name={session.peer.displayName}
                    size="xl"
                  />
                </div>
              )}
              <h3 className="font-display text-2xl font-extrabold tracking-tight drop-shadow">
                {session.peer.displayName}
              </h3>
              <p className="mt-1.5 text-sm font-medium text-white/80 tabular-nums drop-shadow">
                {phaseLabel()}
              </p>
            </div>

            {/* Call Controls */}
            <div className="relative z-20 p-6 pb-8 bg-gradient-to-t from-black/85 via-black/50 to-transparent flex items-center justify-center gap-4">
              {session.phase === 'incoming' ? (
                <>
                  <button
                    type="button"
                    onClick={onDecline}
                    aria-label="Decline call"
                    className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg transition"
                  >
                    <PhoneOff className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={onAccept}
                    aria-label="Accept call"
                    className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-lg transition"
                  >
                    {session.callType === 'video' ? (
                      <Video className="w-6 h-6" />
                    ) : (
                      <Phone className="w-6 h-6" />
                    )}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
                      muted ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30 text-white'
                    }`}
                  >
                    {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>

                  {session.callType === 'video' && (
                    <button
                      type="button"
                      onClick={onToggleCamera}
                      aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                      className={`w-12 h-12 rounded-full flex items-center justify-center transition ${
                        cameraOff ? 'bg-white text-slate-900' : 'bg-white/20 hover:bg-white/30 text-white'
                      }`}
                    >
                      {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onEnd}
                    aria-label="End call"
                    className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg transition"
                  >
                    <PhoneOff className="w-6 h-6" />
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ExternalLink,
  Home,
  LogOut,
  MessageCircle,
  Moon,
  Sun,
  User as UserIcon,
  Users,
  Video,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { Avatar } from './components/Avatar';
import { CallModal, type ActiveCallSession } from './components/CallModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FriendsView } from './components/FriendsView';
import { LoginScreen } from './components/LoginScreen';
import { MessengerView } from './components/MessengerView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PostCard } from './components/PostCard';
import { PostComposer } from './components/PostComposer';
import { ProfileView } from './components/ProfileView';
import { StoryBar } from './components/StoryBar';
import { Tilt3DCard } from './components/Tilt3DCard';
import { useRealtimeWS } from './hooks/useRealtimeWS';
import type {
  CallSignal,
  CallType,
  ChatThread,
  Friendship,
  NavTab,
  Post,
  PublicUser,
  Story,
} from './types';
import { clampStr } from './utils/time';

const RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function getInitialProfileUid(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/u\/([a-zA-Z0-9_\-]+)$/);
  if (pathMatch) return pathMatch[1];
  const paramUid = new URLSearchParams(window.location.search).get('profile');
  if (paramUid && /^[a-zA-Z0-9_\-]+$/.test(paramUid)) return paramUid;
  return null;
}

function ProbashiMediaApp() {
  const initialProfileUid = useMemo(() => getInitialProfileUid(), []);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>(initialProfileUid ? 'profile' : 'feed');
  const [selectedProfileUid, setSelectedProfileUid] = useState<string | null>(initialProfileUid);
  const [chatPartnerId, setChatPartnerId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [users, setUsers] = useState<PublicUser[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);

  // WebRTC Voice & Video Call state
  const [callSession, setCallSession] = useState<ActiveCallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [callToast, setCallToast] = useState<string | null>(null);

  const callSessionRef = useRef<ActiveCallSession | null>(null);
  callSessionRef.current = callSession;
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingOfferRef = useRef<{
    callId: string;
    senderId: string;
    callType: CallType;
    sdp: RTCSessionDescriptionInit;
  } | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const usersRef = useRef<PublicUser[]>([]);
  usersRef.current = users;
  const currentUserRef = useRef<PublicUser | null>(null);
  currentUserRef.current = currentUser;
  const sendCallSignalRef = useRef<(signal: CallSignal) => boolean>(() => false);

  const cleanupCall = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    pendingOfferRef.current = null;
    pendingIceRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
    setCallSession(null);
  }, []);

  const showToast = useCallback((msg: string) => {
    setCallToast(msg);
    setTimeout(() => {
      setCallToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerUid: string) => {
      const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
      pcRef.current = pc;

      const remote = new MediaStream();
      setRemoteStream(remote);

      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => {
          remote.addTrack(track);
        });
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendCallSignalRef.current({
            type: 'call:ice',
            callId,
            recipientId: peerUid,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallSession((prev) =>
            prev && prev.callId === callId ? { ...prev, phase: 'connected' } : prev
          );
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupCall();
        }
      };

      return pc;
    },
    [cleanupCall]
  );

  const handleIncomingCallSignal = useCallback(
    async (signal: CallSignal) => {
      const me = currentUserRef.current;
      if (!me) return;

      if (signal.type === 'call:offer' && signal.senderId && signal.sdp) {
        if (callSessionRef.current) {
          sendCallSignalRef.current({
            type: 'call:reject',
            callId: signal.callId,
            recipientId: signal.senderId,
            reason: 'busy',
          });
          return;
        }

        const caller =
          usersRef.current.find((u) => u.uid === signal.senderId) ||
          ({
            uid: signal.senderId,
            displayName: signal.callerName || 'Member',
            photoURL: signal.callerPhoto || '',
            coverURL: '',
            bio: '',
            discoverable: true,
          } as PublicUser);

        pendingOfferRef.current = {
          callId: signal.callId,
          senderId: signal.senderId,
          callType: signal.callType || 'audio',
          sdp: signal.sdp,
        };
        pendingIceRef.current = [];

        setCallSession({
          callId: signal.callId,
          peer: caller,
          callType: signal.callType || 'audio',
          phase: 'incoming',
        });

        sendCallSignalRef.current({
          type: 'call:ringing',
          callId: signal.callId,
          recipientId: signal.senderId,
        });
      } else if (signal.type === 'call:ringing') {
        setCallSession((prev) =>
          prev && prev.callId === signal.callId && prev.phase === 'outgoing'
            ? { ...prev, phase: 'ringing' }
            : prev
        );
      } else if (signal.type === 'call:answer' && signal.sdp) {
        const pc = pcRef.current;
        if (pc && callSessionRef.current?.callId === signal.callId) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const cand of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            }
            pendingIceRef.current = [];
            setCallSession((prev) =>
              prev && prev.callId === signal.callId ? { ...prev, phase: 'connected' } : prev
            );
          } catch {
            cleanupCall();
          }
        }
      } else if (signal.type === 'call:ice' && signal.candidate) {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          } catch {
            // Ignore stale candidate
          }
        } else {
          pendingIceRef.current.push(signal.candidate);
        }
      } else if (
        signal.type === 'call:reject' ||
        signal.type === 'call:end' ||
        signal.type === 'call:unavailable'
      ) {
        if (callSessionRef.current?.callId === signal.callId) {
          if (signal.type === 'call:unavailable') {
            showToast('User is currently offline.');
          } else if (signal.type === 'call:reject') {
            showToast(signal.reason === 'busy' ? 'User is on another call.' : 'Call declined.');
          }
          cleanupCall();
        }
      }
    },
    [cleanupCall, showToast]
  );

  const { onlineUsers, typingByChat, sendTyping, sendCallSignal } = useRealtimeWS(
    currentUser?.uid || null,
    handleIncomingCallSignal
  );
  sendCallSignalRef.current = sendCallSignal;

  const handleStartCall = async (peer: PublicUser, callType: CallType) => {
    if (!currentUser || peer.uid === currentUser.uid || callSession) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Microphone/camera is not supported on this browser.');
      return;
    }

    const callId = `${currentUser.uid}_${peer.uid}_${Date.now()}`;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setMuted(false);
      setCameraOff(false);
      setCallSession({
        callId,
        peer,
        callType,
        phase: 'outgoing',
      });

      const pc = createPeerConnection(callId, peer.uid);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const sent = sendCallSignal({
        type: 'call:offer',
        callId,
        recipientId: peer.uid,
        callType,
        callerName: currentUser.displayName,
        callerPhoto: currentUser.photoURL,
        sdp: pc.localDescription?.toJSON() || offer,
      });

      if (!sent) {
        cleanupCall();
        showToast('Reconnecting call server... Please try again.');
      }
    } catch (err) {
      cleanupCall();
      showToast(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Please allow microphone and camera permissions to make a call.'
          : 'Could not start call. Please check microphone/camera.'
      );
    }
  };

  const handleAcceptCall = async () => {
    const pending = pendingOfferRef.current;
    const session = callSessionRef.current;
    if (!pending || !session) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: pending.callType === 'video',
      });
      localStreamRef.current = stream;
      setLocalStream(stream);

      const pc = createPeerConnection(pending.callId, pending.senderId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(pending.sdp));
      for (const cand of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendCallSignal({
        type: 'call:answer',
        callId: pending.callId,
        recipientId: pending.senderId,
        sdp: pc.localDescription?.toJSON() || answer,
      });

      setCallSession((prev) =>
        prev && prev.callId === pending.callId ? { ...prev, phase: 'connected' } : prev
      );
      pendingOfferRef.current = null;
    } catch {
      sendCallSignal({
        type: 'call:reject',
        callId: pending.callId,
        recipientId: pending.senderId,
        reason: 'error',
      });
      cleanupCall();
      showToast('Microphone or camera permission denied.');
    }
  };

  const handleDeclineCall = () => {
    const session = callSessionRef.current;
    if (session) {
      sendCallSignal({
        type: 'call:reject',
        callId: session.callId,
        recipientId: session.peer.uid,
        reason: 'declined',
      });
    }
    cleanupCall();
  };

  const handleEndCall = () => {
    const session = callSessionRef.current;
    if (session) {
      sendCallSignal({
        type: 'call:end',
        callId: session.callId,
        recipientId: session.peer.uid,
      });
    }
    cleanupCall();
  };

  const handleToggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const handleToggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCameraOff(nextOff);
  };

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Listen to Firebase Auth state and ensure user profile documents exist
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setCurrentUser(null);
        setAuthReady(true);
        return;
      }

      try {
        const publicRef = doc(db, 'users_public', user.uid);
        const privateRef = doc(db, 'users_private', user.uid);
        const publicSnap = await getDoc(publicRef);

        if (!publicSnap.exists()) {
          const initialPublic: Omit<PublicUser, 'createdAt' | 'updatedAt'> = {
            uid: user.uid,
            displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 80),
            photoURL: clampStr(user.photoURL || '', 500),
            coverURL: '/src/assets/images/default_cover_3d_1795709290228.jpg',
            bio: '',
            discoverable: true,
          };
          await setDoc(publicRef, {
            ...initialPublic,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setCurrentUser(initialPublic);
        } else {
          setCurrentUser(publicSnap.data() as PublicUser);
        }

        const privateSnap = await getDoc(privateRef);
        if (!privateSnap.exists() && user.email) {
          await setDoc(privateRef, {
            uid: user.uid,
            email: clampStr(user.email, 200),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users_public/${user.uid}`);
      } finally {
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  // Subscribe to real-time Firestore collections once authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubSelf = onSnapshot(
      doc(db, 'users_public', firebaseUser.uid),
      (snap) => {
        if (snap.exists()) {
          setCurrentUser(snap.data() as PublicUser);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users_public/${firebaseUser.uid}`)
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'users_public'), where('discoverable', '==', true)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as PublicUser));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users_public')
    );

    const unsubPosts = onSnapshot(
      query(collection(db, 'posts'), where('visibility', '==', 'public')),
      (snap) => {
        const list: Post[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Post, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return tb - ta;
        });
        setPosts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'posts')
    );

    const unsubStories = onSnapshot(
      query(collection(db, 'stories'), where('visibility', '==', 'public')),
      (snap) => {
        const list: Story[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Story, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return tb - ta;
        });
        setStories(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'stories')
    );

    const unsubChats = onSnapshot(
      query(
        collection(db, 'chats'),
        where('participants', 'array-contains', firebaseUser.uid)
      ),
      (snap) => {
        const list: ChatThread[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatThread, 'id'>),
        }));
        list.sort((a, b) => {
          const ta = a.updatedAt?.toMillis?.() ?? Date.now();
          const tb = b.updatedAt?.toMillis?.() ?? Date.now();
          return tb - ta;
        });
        setChats(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );

    const unsubFriendships = onSnapshot(
      query(
        collection(db, 'friendships'),
        where('participants', 'array-contains', firebaseUser.uid)
      ),
      (snap) => {
        const list: Friendship[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Friendship, 'id'>),
        }));
        setFriendships(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'friendships')
    );

    return () => {
      unsubSelf();
      unsubUsers();
      unsubPosts();
      unsubStories();
      unsubChats();
      unsubFriendships();
    };
  }, [authReady, firebaseUser]);

  const handleGoogleLogin = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname || window.location.origin : '';
        setAuthError(
          `Unauthorized domain (${host || 'local file'}). Add this domain in Firebase Auth -> Settings -> Authorized domains, or run from your published HTTPS URL.`
        );
      } else {
        setAuthError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    cleanupCall();
    await signOut(auth);
    setActiveTab('feed');
    setSelectedProfileUid(null);
    setChatPartnerId(null);
  };

  const openProfile = (uid: string) => {
    setSelectedProfileUid(uid);
    setActiveTab('profile');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/u/${uid}`);
    }
  };

  const openMessengerWith = (uid: string) => {
    setChatPartnerId(uid);
    setActiveTab('messenger');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/u/')) {
      window.history.replaceState(null, '', '/');
    }
  };

  const switchMainTab = (tab: NavTab) => {
    if (tab === 'profile' && currentUser) {
      openProfile(currentUser.uid);
      return;
    }
    setActiveTab(tab);
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/u/')) {
      window.history.replaceState(null, '', '/');
    }
  };

  const videoPosts = useMemo(
    () => posts.filter((p) => p.mediaType === 'video'),
    [posts]
  );

  const pendingFriendRequestsCount = useMemo(() => {
    if (!currentUser) return 0;
    return friendships.filter(
      (f) => f.status === 'pending' && f.recipientId === currentUser.uid
    ).length;
  }, [friendships, currentUser]);

  const profileTargetUser = useMemo(() => {
    if (!currentUser) return null;
    if (!selectedProfileUid || selectedProfileUid === currentUser.uid) return currentUser;
    return users.find((u) => u.uid === selectedProfileUid) || currentUser;
  }, [currentUser, selectedProfileUid, users]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#eef2f7] dark:bg-slate-950 flex items-center justify-center">
        <div className="card-3d rounded-3xl px-8 py-6 flex items-center gap-4">
          <img
            src="/src/assets/images/brand_logo_3d_1795709289555.jpg"
            alt="Probashi Media"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-xl object-cover shadow"
          />
          <span className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Loading Probashi Media...
          </span>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !currentUser) {
    return (
      <>
        <LoginScreen onGoogleLogin={handleGoogleLogin} errorMessage={authError} />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#eef2f7] dark:bg-slate-950 pb-20 lg:pb-8">
      {/* Sticky 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Title */}
          <button
            type="button"
            onClick={() => switchMainTab('feed')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <img
              src="/src/assets/images/brand_logo_3d_1795709289555.jpg"
              alt="Probashi Media"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover shadow-sm"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              Probashi Media
            </span>
          </button>

          {/* Zone 2: Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-5">
            {(
              [
                { id: 'feed', label: 'Feed' },
                { id: 'videos', label: 'Short Video' },
                { id: 'friends', label: 'Friends', badge: pendingFriendRequestsCount },
                { id: 'messenger', label: 'Messenger' },
                { id: 'profile', label: 'Profile' },
              ] as const
            ).map((item) => {
              const isActive = activeTab === item.id;
              const badge = 'badge' in item ? item.badge : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchMainTab(item.id)}
                  className={`min-h-[44px] px-1 text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 inline-flex items-center gap-1.5 transition-colors ${
                    isActive
                      ? 'border-[#0866FF] text-[#0866FF]'
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.id === 'videos' && <Video className="w-3.5 h-3.5 shrink-0" />}
                  <span>{item.label}</span>
                  {badge > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="btn-3d-surface min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="btn-3d-surface min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Multi-Column Workspace */}
      <main
        className={`max-w-7xl mx-auto px-4 sm:px-6 pt-5 grid gap-6 ${
          activeTab === 'messenger'
            ? 'grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)]'
            : 'grid-cols-1 lg:grid-cols-[260px_minmax(0,660px)] xl:grid-cols-[260px_minmax(0,1fr)_300px]'
        }`}
      >
        {/* Left Sidebar (Desktop) */}
        <aside className="hidden lg:flex flex-col gap-5">
          <Tilt3DCard intensity={4} className="card-3d rounded-3xl p-5 space-y-4">
            <button
              type="button"
              onClick={() => openProfile(currentUser.uid)}
              className="w-full flex items-center gap-3 text-left"
            >
              <Avatar
                src={currentUser.photoURL}
                name={currentUser.displayName}
                size="md"
                online={onlineUsers.has(currentUser.uid)}
              />
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {currentUser.displayName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  View &amp; edit profile
                </p>
              </div>
            </button>

            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-3 gap-2 text-center tabular-nums">
              <div>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">
                  {posts.length}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Posts</p>
              </div>
              <div>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">
                  {videoPosts.length}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Videos</p>
              </div>
              <div>
                <p className="text-base font-extrabold text-slate-900 dark:text-white">
                  {users.length}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Members</p>
              </div>
            </div>
          </Tilt3DCard>

          <div className="card-3d rounded-3xl p-4 space-y-1.5">
            <button
              type="button"
              onClick={() => switchMainTab('feed')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition ${
                activeTab === 'feed'
                  ? 'btn-3d-primary text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>News Feed</span>
            </button>
            <button
              type="button"
              onClick={() => switchMainTab('videos')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition ${
                activeTab === 'videos'
                  ? 'btn-3d-primary text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>Short Video</span>
            </button>
            <button
              type="button"
              onClick={() => switchMainTab('friends')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-semibold transition ${
                activeTab === 'friends'
                  ? 'btn-3d-primary text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-3">
                <Users className="w-4 h-4" />
                <span>Friends</span>
              </span>
              {pendingFriendRequestsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-bold">
                  {pendingFriendRequestsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => switchMainTab('messenger')}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition ${
                activeTab === 'messenger'
                  ? 'btn-3d-primary text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>Messenger</span>
            </button>
            <button
              type="button"
              onClick={() => openProfile(currentUser.uid)}
              className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition ${
                activeTab === 'profile'
                  ? 'btn-3d-primary text-white'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <UserIcon className="w-4 h-4" />
              <span>My Profile</span>
            </button>
            <a
              href="https://gofile.io/"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <span className="flex items-center gap-3">
                <ExternalLink className="w-4 h-4 text-[#0866FF]" />
                <span>GoFile</span>
              </span>
              <span className="text-[11px] text-slate-400">gofile.io</span>
            </a>
          </div>
        </aside>

        {/* Center Main Column */}
        <section className="min-w-0 space-y-5">
          {activeTab === 'feed' && (
            <>
              <StoryBar currentUser={currentUser} stories={stories} />
              <PostComposer currentUser={currentUser} />
              <div className="space-y-5">
                {posts.length === 0 ? (
                  <div className="card-3d rounded-3xl p-8 text-center">
                    <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Your feed is ready
                    </p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Upload a photo or video above to share the first post on Probashi Media.
                    </p>
                  </div>
                ) : (
                  posts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      isAuthorOnline={onlineUsers.has(post.authorId)}
                      onSelectAuthor={openProfile}
                    />
                  ))
                )}
              </div>
            </>
          )}

          {activeTab === 'videos' && (
            <>
              <PostComposer currentUser={currentUser} />
              <div className="space-y-5">
                {videoPosts.length === 0 ? (
                  <div className="card-3d rounded-3xl p-8 text-center">
                    <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      No short videos uploaded yet
                    </p>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Click the Short Video button above to upload MP4 or WebM clips directly.
                    </p>
                  </div>
                ) : (
                  videoPosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      isAuthorOnline={onlineUsers.has(post.authorId)}
                      onSelectAuthor={openProfile}
                    />
                  ))
                )}
              </div>
            </>
          )}

          {activeTab === 'friends' && (
            <FriendsView
              currentUser={currentUser}
              users={users}
              friendships={friendships}
              onlineUsers={onlineUsers}
              onOpenProfile={openProfile}
              onStartChat={openMessengerWith}
              onStartCall={handleStartCall}
            />
          )}

          {activeTab === 'messenger' && (
            <MessengerView
              currentUser={currentUser}
              users={users}
              chats={chats}
              onlineUsers={onlineUsers}
              typingByChat={typingByChat}
              sendTyping={sendTyping}
              onStartCall={handleStartCall}
              initialPartnerId={chatPartnerId}
            />
          )}

          {activeTab === 'profile' && profileTargetUser && (
            <ProfileView
              profileUser={profileTargetUser}
              currentUser={currentUser}
              posts={posts}
              friendships={friendships}
              onlineUsers={onlineUsers}
              onStartChat={openMessengerWith}
              onStartCall={handleStartCall}
              onSelectAuthor={openProfile}
            />
          )}
        </section>

        {/* Right Contacts Sidebar (Desktop XL) */}
        {activeTab !== 'messenger' && (
          <aside className="hidden xl:flex flex-col gap-5">
            <div className="card-3d rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#0866FF]" />
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Community Contacts
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {onlineUsers.size} online
                </span>
              </div>

              <div className="space-y-1 max-h-[420px] overflow-y-auto">
                {users.map((member) => {
                  const isOnline = onlineUsers.has(member.uid);
                  return (
                    <button
                      key={member.uid}
                      type="button"
                      onClick={() => openMessengerWith(member.uid)}
                      className="w-full min-h-[48px] px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-center justify-between gap-2.5 text-left transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={member.photoURL}
                          name={member.displayName}
                          size="sm"
                          online={isOnline}
                        />
                        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {member.uid === currentUser.uid
                            ? `${member.displayName} (You)`
                            : member.displayName}
                        </span>
                      </div>
                      <MessageCircle className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            <Tilt3DCard intensity={5} className="card-3d rounded-3xl overflow-hidden p-3 space-y-3">
              <img
                src="/src/assets/images/welcome_hero_3d_1795709289565.jpg"
                alt="Probashi Media 3D Experience"
                referrerPolicy="no-referrer"
                className="w-full h-36 rounded-2xl object-cover"
              />
              <div className="px-1 pb-1">
                <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Probashi Media 3D
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Share photos, stream short videos, add friends, and voice/video call live.
                </p>
              </div>
            </Tilt3DCard>
          </aside>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Natural Thumb Zone) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-5 items-center">
        {(
          [
            { id: 'feed', label: 'Feed', Icon: Home, iconClass: 'w-5 h-5' },
            { id: 'videos', label: 'Short Video', Icon: Video, iconClass: 'w-4 h-4' },
            {
              id: 'friends',
              label: 'Friends',
              Icon: Users,
              iconClass: 'w-5 h-5',
              badge: pendingFriendRequestsCount,
            },
            { id: 'messenger', label: 'Messenger', Icon: MessageCircle, iconClass: 'w-5 h-5' },
            { id: 'profile', label: 'Profile', Icon: UserIcon, iconClass: 'w-5 h-5' },
          ] as const
        ).map((item) => {
          const isActive = activeTab === item.id;
          const Icon = item.Icon;
          const badge = 'badge' in item ? item.badge : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchMainTab(item.id)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive
                  ? 'text-[#0866FF]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <div className="relative flex items-center justify-center h-5">
                <Icon className={item.iconClass} />
                {badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-semibold tracking-tight leading-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {callToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-2xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-xl">
          {callToast}
        </div>
      )}

      <CallModal
        session={callSession}
        localStream={localStream}
        remoteStream={remoteStream}
        muted={muted}
        cameraOff={cameraOff}
        onAccept={handleAcceptCall}
        onDecline={handleDeclineCall}
        onEnd={handleEndCall}
        onToggleMute={handleToggleMute}
        onToggleCamera={handleToggleCamera}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ProbashiMediaApp />
    </ErrorBoundary>
  );
}

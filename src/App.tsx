/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useState, useEffect, useRef } from 'react';
import { 
  Bot, 
  ShoppingBag, 
  Search, 
  MapPin, 
  ShieldAlert, 
  CheckCircle2, 
  Clock, 
  ChevronRight, 
  Send, 
  Sparkles, 
  User, 
  Terminal, 
  Award, 
  RefreshCw,
  X,
  Plus,
  Minus,
  UtensilsCrossed,
  Check,
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Users,
  CloudSun,
  RotateCcw,
  LogIn,
  LogOut,
  Loader2
} from 'lucide-react';
import GroupOrderPanel from './components/GroupOrderPanel';
import AuthModal from './components/AuthModal';
import ProfileModal from './components/ProfileModal';
import { useFirebaseAuth } from './contexts/FirebaseContext';
import {
  ensureUserProfile,
  loadUserOrdersFromFirestore,
  saveOrderToFirestore,
  updateOrderStatusInFirestore,
  saveCartToFirestore,
  loadCartFromFirestore,
  isTerminalStatus,
} from './lib/firestoreSync';

interface Message {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  toolTrace?: any[];
  isOrderUpdate?: boolean;
}

export default function App() {
  const { firebaseUser, authReady, signOutFirebase } = useFirebaseAuth();
  const [activeTab, setActiveTab] = useState<'chat' | 'restaurants' | 'orders' | 'group' | 'evals' | 'mcp'>('chat');
  const [initialGroupCode, setInitialGroupCode] = useState<string>('');
  const DEFAULT_TOKEN = 'token_default_12345';
  const [token, setToken] = useState<string>(() => {
    try {
      return localStorage.getItem('twiggy_token') || DEFAULT_TOKEN;
    } catch {
      return DEFAULT_TOKEN;
    }
  });
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('twiggy_signed_in') === '1';
    } catch {
      return false;
    }
  });
  const isLoggedIn = isSignedIn || Boolean(firebaseUser) || token !== DEFAULT_TOKEN;
  const [profile, setProfile] = useState<any>({
    name: 'Test User',
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 500,
    address: '123 MG Road, Bengaluru'
  });

  // Chat state
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: "Hi! I'm Genie, your Twiggy AI food ordering assistant. Tell me what you're craving (e.g., 'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian'), or ask me to find restaurants!"
    }
  ]);
  const [inputMessage, setInputMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Cart & Orders state
  const [cart, setCart] = useState<any>({ items: [] });
  const [orders, setOrders] = useState<any[]>([]);
  const [orderPreview, setOrderPreview] = useState<any>(null);
  const [showCartDrawer, setShowCartDrawer] = useState(false);

  // Restaurants state
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<any>(null);
  const [menu, setMenu] = useState<any>(null);
  const [searchCity, setSearchCity] = useState('Bengaluru');
  const [searchQuery, setSearchQuery] = useState('');

  // Evals state
  const [evalResult, setEvalResult] = useState<any>(null);
  const [isRunningEvals, setIsRunningEvals] = useState(false);

  // Voice ordering & contextual suggestions state
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const [mealContext, setMealContext] = useState<any>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimeoutRef = useRef<number | null>(null);
  const orderStreamsRef = useRef<Map<string, EventSource>>(new Map());
  const seenStatusesRef = useRef<Set<string>>(new Set());
  const firestoreOrderStatusRef = useRef<Map<string, string>>(new Map());
  const firestoreOrdersListRef = useRef<any[]>([]);
  const firestoreOrdersReadyRef = useRef<string | null>(null);
  const syncingOrderIdsRef = useRef<Set<string>>(new Set());
  const hydratedUidRef = useRef<string | null>(null);
  const rehydratingTokenRef = useRef<boolean>(false);
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  function getMatchingFirebaseUser(profileEmail?: string) {
    const activeFbUser = firebaseUserRef.current;
    if (!activeFbUser) return null;
    const fbEmail = (activeFbUser.email || '').trim().toLowerCase();
    const activeEmail = (profileEmail || profile?.email || '').trim().toLowerCase();
    if (activeEmail && fbEmail && activeEmail !== fbEmail) return null;
    return activeFbUser;
  }

  const SAVED_PROFILE_KEY = 'twiggy_saved_profile';
  const SAVED_ORDERS_PREFIX = 'twiggy_saved_orders:';

  async function safeJson(res: Response): Promise<any> {
    const text = await res.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }

  function loadSavedProfile(): any | null {
    try {
      const raw = localStorage.getItem(SAVED_PROFILE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function saveLocalProfile(p: any) {
    if (!p || typeof p !== 'object') return;
    try {
      const { passwordHash: _omit, password: _omit2, ...safe } = p;
      localStorage.setItem(SAVED_PROFILE_KEY, JSON.stringify(safe));
    } catch {
      // ignore storage errors
    }
  }

  function clearLocalProfile() {
    try {
      localStorage.removeItem(SAVED_PROFILE_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function getSavedOrdersKey(email?: string): string | null {
    const clean = String(email || '').trim().toLowerCase();
    return clean ? `${SAVED_ORDERS_PREFIX}${clean}` : null;
  }

  function loadSavedOrders(email?: string): any[] {
    const key = getSavedOrdersKey(email);
    if (!key) return [];
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function persistLocalOrders(email: string | undefined, list: any[]) {
    const key = getSavedOrdersKey(email);
    if (!key || !Array.isArray(list)) return;
    try {
      const safeList = list.slice(0, 50).map((o) => ({ ...o, source: o?.source || 'local' }));
      localStorage.setItem(key, JSON.stringify(safeList));
    } catch {
      // ignore storage quota errors
    }
  }

  // Toast notification state
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  function notify(message: string, type: 'success' | 'error' = 'success') {
    setToast({ message, type });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 3500);
  }

  // Detect shareable ?group=CODE link on initial load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('group');
    if (code) {
      setInitialGroupCode(code.toUpperCase());
      setActiveTab('group');
    }
  }, []);

  // Load profile, cart, orders and persist token (wait for authReady before checking token validity)
  useEffect(() => {
    if (!authReady) return;
    try {
      localStorage.setItem('twiggy_token', token);
    } catch {
      // ignore storage quota errors
    }
    fetchProfile(token);
    fetchCart(token);
    fetchOrders(token);
    fetchRestaurants();
  }, [token, authReady]);

  // Hydrate cloud profile, orders, and cart when Firebase Auth resolves
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      hydratedUidRef.current = null;
      firestoreOrdersReadyRef.current = null;
      syncingOrderIdsRef.current.clear();
      firestoreOrderStatusRef.current.clear();
      firestoreOrdersListRef.current = [];
      return;
    }
    if (hydratedUidRef.current === firebaseUser.uid) return;
    hydratedUidRef.current = firebaseUser.uid;
    firestoreOrdersReadyRef.current = null;

    let cancelled = false;
    (async () => {
      try {
        const fsProfile = await ensureUserProfile(firebaseUser);
        if (cancelled) return;
        setProfile(fsProfile);
        setSearchCity(fsProfile.city);

        const fsOrders = await loadUserOrdersFromFirestore(firebaseUser.uid);
        if (cancelled) return;
        firestoreOrdersListRef.current = fsOrders;
        firestoreOrderStatusRef.current.clear();
        for (const fo of fsOrders) {
          firestoreOrderStatusRef.current.set(fo.id, fo.status);
        }
        firestoreOrdersReadyRef.current = firebaseUser.uid;
        setOrders((prev) => mergeOrders(prev, fsOrders));

        const fsCart = await loadCartFromFirestore(firebaseUser.uid);
        if (!cancelled && fsCart && Array.isArray(fsCart.items) && fsCart.items.length > 0) {
          setCart((prev: any) => (prev?.items?.length > 0 ? prev : fsCart));
        }

        // Ensure backend MCP session matches Firestore profile after reloads/cold starts
        if (token === DEFAULT_TOKEN) {
          await bridgeFirestoreProfileToToken(fsProfile);
        }
      } catch (e) {
        console.error('Firestore hydration error:', e);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid]);

  // Load time-of-day (IST) & city weather contextual suggestions
  useEffect(() => {
    const city = profile?.city || searchCity || 'Bengaluru';
    fetch(`/api/context?city=${encodeURIComponent(city)}`)
      .then((r) => r.json())
      .then((data) => setMealContext(data))
      .catch(() => {});
  }, [profile?.city, searchCity]);

  // Subscribe to SSE live order tracking and push status transitions into Genie chat (G3)
  useEffect(() => {
    for (const ord of orders) {
      if (!ord?.id) continue;
      if (ord.status === 'DELIVERED' || ord.status === 'CANCELLED') continue;
      // Skip persisted cloud/local orders that do not have an active in-memory simulator
      if (ord.source === 'firestore' || ord.source === 'local') continue;
      if (orderStreamsRef.current.has(ord.id)) continue;

      const es = new EventSource(`/api/orders/${encodeURIComponent(ord.id)}/stream?token=${encodeURIComponent(token)}`);
      es.onmessage = (evt) => {
        try {
          const updated = JSON.parse(evt.data);
          if (!updated?.id || !updated?.status) return;
          const key = `${updated.id}:${updated.status}`;
          if (!seenStatusesRef.current.has(key)) {
            seenStatusesRef.current.add(key);
            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant',
                isOrderUpdate: true,
                content: `📦 Live Order Update · ${updated.id} (${updated.restaurantName || 'Restaurant'}): ${String(updated.status).replace(/_/g, ' ')} · ETA ~${updated.etaMinutes ?? 0} mins`
              }
            ]);
            const activeFbUser = getMatchingFirebaseUser();
            if (activeFbUser) {
              const prevStatus = firestoreOrderStatusRef.current.get(updated.id);
              if (prevStatus && prevStatus !== updated.status && !isTerminalStatus(prevStatus)) {
                firestoreOrderStatusRef.current.set(updated.id, updated.status);
                updateOrderStatusInFirestore(
                  activeFbUser.uid,
                  updated.id,
                  prevStatus,
                  updated.status,
                  updated.etaMinutes ?? 0
                ).catch(() => {});
              }
            }
            fetchOrders();
          }
          if (updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
            es.close();
            orderStreamsRef.current.delete(updated.id);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        es.close();
        orderStreamsRef.current.delete(ord.id);
      };
      orderStreamsRef.current.set(ord.id, es);
    }
  }, [orders, token, firebaseUser]);

  useEffect(() => {
    return () => {
      orderStreamsRef.current.forEach((es) => es.close());
      orderStreamsRef.current.clear();
      if (recordTimeoutRef.current !== null) {
        window.clearTimeout(recordTimeoutRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Lock background page scroll while cart drawer is open
  useEffect(() => {
    if (!showCartDrawer) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [showCartDrawer]);

  useEffect(() => {
    chatScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Poll orders status every 5 seconds for live simulation (pauses when tab hidden or offline)
  useEffect(() => {
    if (!authReady) return;
    const controller = new AbortController();
    const interval = setInterval(() => {
      if (token && !document.hidden && navigator.onLine !== false) {
        fetchOrders(token, { silent: true, signal: controller.signal });
      }
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [token, authReady, firebaseUser?.uid]);

  function mergeOrders(liveOrders: any[], cloudOrders: any[]): any[] {
    const byId = new Map<string, any>();
    for (const ord of cloudOrders) {
      if (ord?.id) byId.set(ord.id, ord);
    }
    for (const ord of liveOrders) {
      if (ord?.id) byId.set(ord.id, ord);
    }
    return Array.from(byId.values()).sort(
      (a, b) => Number(new Date(b.createdAt).getTime() || 0) - Number(new Date(a.createdAt).getTime() || 0)
    );
  }

  async function bridgeFirestoreProfileToToken(fsProfile: any): Promise<string | null> {
    if (rehydratingTokenRef.current) return null;
    rehydratingTokenRef.current = true;
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fsProfile),
      });
      const data = await safeJson(res);
      if (res.ok && data?.token) {
        setToken(data.token);
        try {
          localStorage.setItem('twiggy_token', data.token);
        } catch {
          // ignore
        }
        return data.token;
      }
      return null;
    } catch {
      return null;
    } finally {
      rehydratingTokenRef.current = false;
    }
  }

  async function ensureFreshBackendToken(): Promise<string> {
    const activeFbUser = firebaseUserRef.current;
    if (activeFbUser) {
      try {
        const fsProfile = await ensureUserProfile(activeFbUser);
        setProfile(fsProfile);
        saveLocalProfile(fsProfile);
        const fresh = await bridgeFirestoreProfileToToken(fsProfile);
        if (fresh) return fresh;
      } catch {
        // fall through to saved/default profile
      }
    }
    const saved = loadSavedProfile();
    if (saved?.email) {
      const fresh = await bridgeFirestoreProfileToToken(saved);
      if (fresh) return fresh;
    }
    setToken(DEFAULT_TOKEN);
    try {
      localStorage.setItem('twiggy_token', DEFAULT_TOKEN);
    } catch {
      // ignore
    }
    return DEFAULT_TOKEN;
  }

  async function fetchWithSession(
    url: string,
    buildBody: (activeToken: string) => Record<string, unknown>
  ): Promise<{ res: Response; data: any; activeToken: string }> {
    let activeToken = token || DEFAULT_TOKEN;
    let res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
      },
      body: JSON.stringify(buildBody(activeToken)),
    });
    if (res.status === 401) {
      activeToken = await ensureFreshBackendToken();
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`,
        },
        body: JSON.stringify(buildBody(activeToken)),
      });
    }
    const data = await safeJson(res);
    return { res, data, activeToken };
  }

  async function fetchProfile(targetToken = token) {
    try {
      const res = await fetch(`/api/profile?token=${encodeURIComponent(targetToken)}`);
      if (res.status === 401 && targetToken !== DEFAULT_TOKEN) {
        const activeFbUser = firebaseUserRef.current;
        if (activeFbUser) {
          const fsProfile = await ensureUserProfile(activeFbUser);
          setProfile(fsProfile);
          saveLocalProfile(fsProfile);
          await bridgeFirestoreProfileToToken(fsProfile);
          return;
        }
        // Restore email user's non-sensitive session profile seamlessly after server restart/cold start
        const savedProfile = loadSavedProfile();
        if (savedProfile?.email) {
          setProfile(savedProfile);
          const restoredOrders = loadSavedOrders(savedProfile.email);
          if (restoredOrders.length > 0) {
            setOrders((prev) => mergeOrders(prev, restoredOrders));
          }
          const newToken = await bridgeFirestoreProfileToToken(savedProfile);
          if (newToken) return;
        }
        try {
          localStorage.removeItem('twiggy_token');
          localStorage.removeItem('twiggy_signed_in');
        } catch {
          // ignore
        }
        setIsSignedIn(false);
        setToken(DEFAULT_TOKEN);
        setOrderPreview(null);
        return;
      }
      const data = await safeJson(res);
      if (res.ok && data && !data.error && data.diet) {
        setProfile(data);
        if (targetToken !== DEFAULT_TOKEN) {
          saveLocalProfile(data);
        }
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || e?.name === 'TypeError') return;
      console.error(e);
    }
  }

  function resetOrderStreams() {
    orderStreamsRef.current.forEach((es) => es.close());
    orderStreamsRef.current.clear();
    seenStatusesRef.current.clear();
  }

  function handleAuthenticated(newToken: string, newProfile: any) {
    resetOrderStreams();
    setOrderPreview(null);
    const localBackup = loadSavedOrders(newProfile?.email);
    setOrders(mergeOrders(firestoreOrdersListRef.current, localBackup));
    setCart({ items: [] });
    setIsSignedIn(true);
    try {
      localStorage.setItem('twiggy_signed_in', '1');
    } catch {
      // ignore
    }
    setToken(newToken);
    if (newProfile) {
      setProfile(newProfile);
      saveLocalProfile(newProfile);
      if (newProfile?.city) setSearchCity(newProfile.city);
    }
    // Avoid duplicate concurrent fetches when setToken already triggers the [token, authReady] effect
    if (newToken === token) {
      fetchCart(newToken);
      fetchOrders(newToken);
    }
  }

  async function handleSignOut() {
    resetOrderStreams();
    setOrderPreview(null);
    setOrders([]);
    setCart({ items: [] });
    hydratedUidRef.current = null;
    firestoreOrdersReadyRef.current = null;
    syncingOrderIdsRef.current.clear();
    firestoreOrderStatusRef.current.clear();
    firestoreOrdersListRef.current = [];
    clearLocalProfile();
    setIsSignedIn(false);
    if (firebaseUserRef.current) {
      try {
        await signOutFirebase();
      } catch (e) {
        console.error('Firebase sign-out error:', e);
      }
    }
    setToken(DEFAULT_TOKEN);
    try {
      localStorage.removeItem('twiggy_token');
      localStorage.removeItem('twiggy_signed_in');
    } catch {
      // ignore
    }
    fetchProfile(DEFAULT_TOKEN);
    fetchCart(DEFAULT_TOKEN);
    fetchOrders(DEFAULT_TOKEN);
    notify('Signed out. Switched back to demo user.', 'success');
  }

  async function fetchCart(targetToken = token) {
    try {
      const res = await fetch(`/api/cart?token=${encodeURIComponent(targetToken)}`);
      const data = await safeJson(res);
      if (res.ok && Array.isArray(data?.items)) {
        setCart(data);
      } else {
        setCart({ items: [] });
      }
    } catch (e) {
      console.error(e);
      setCart({ items: [] });
    }
  }

  async function syncOrdersToFirestore(liveOrders: any[], profileEmail?: string) {
    const activeFbUser = getMatchingFirebaseUser(profileEmail);
    if (!activeFbUser) return;
    if (firestoreOrdersReadyRef.current !== activeFbUser.uid) return;
    for (const ord of liveOrders) {
      if (!ord?.id || syncingOrderIdsRef.current.has(ord.id)) continue;
      const knownStatus = firestoreOrderStatusRef.current.get(ord.id);
      if (!knownStatus) {
        syncingOrderIdsRef.current.add(ord.id);
        try {
          const persistedStatus = await saveOrderToFirestore(activeFbUser.uid, ord);
          if (!persistedStatus) continue;
          firestoreOrderStatusRef.current.set(ord.id, persistedStatus);
          firestoreOrdersListRef.current = mergeOrders([ord], firestoreOrdersListRef.current);
          if (ord.status && ord.status !== persistedStatus && !isTerminalStatus(persistedStatus)) {
            await updateOrderStatusInFirestore(
              activeFbUser.uid,
              ord.id,
              persistedStatus,
              ord.status,
              ord.etaMinutes ?? 0
            );
            firestoreOrderStatusRef.current.set(ord.id, ord.status);
          }
        } catch (err) {
          console.warn('Firestore order sync skipped:', err);
        } finally {
          syncingOrderIdsRef.current.delete(ord.id);
        }
      } else if (knownStatus !== ord.status && !isTerminalStatus(knownStatus)) {
        syncingOrderIdsRef.current.add(ord.id);
        firestoreOrderStatusRef.current.set(ord.id, ord.status);
        firestoreOrdersListRef.current = mergeOrders([ord], firestoreOrdersListRef.current);
        try {
          await updateOrderStatusInFirestore(
            activeFbUser.uid,
            ord.id,
            knownStatus,
            ord.status,
            ord.etaMinutes ?? 0
          );
        } catch {
          // ignore race/terminal state rejection on already-settled order
        } finally {
          syncingOrderIdsRef.current.delete(ord.id);
        }
      }
    }
  }

  async function fetchOrders(
    targetToken = token,
    options?: { silent?: boolean; signal?: AbortSignal }
  ) {
    try {
      const res = await fetch(`/api/orders?token=${encodeURIComponent(targetToken)}`, {
        signal: options?.signal
      });
      const data = await safeJson(res);
      if (res.ok && Array.isArray(data)) {
        const email = profile?.email || loadSavedProfile()?.email;
        const activeFbUser = getMatchingFirebaseUser(email);
        if (activeFbUser) {
          await syncOrdersToFirestore(data, email);
          const merged = mergeOrders(data, firestoreOrdersListRef.current);
          setOrders(merged);
          persistLocalOrders(activeFbUser.email || email, merged);
        } else {
          const localBackup = targetToken === DEFAULT_TOKEN ? [] : loadSavedOrders(email);
          const merged = mergeOrders(data, localBackup);
          setOrders(merged);
          if (targetToken !== DEFAULT_TOKEN && merged.length > 0) {
            persistLocalOrders(email, merged);
          }
        }
      }
    } catch (e: any) {
      if (options?.silent || e?.name === 'AbortError' || e?.name === 'TypeError') {
        return;
      }
      console.error(e);
    }
  }

  async function fetchRestaurants() {
    try {
      const res = await fetch(`/api/restaurants?city=${searchCity}&search=${searchQuery}`);
      const data = await res.json();
      if (Array.isArray(data)) setRestaurants(data);
    } catch (e) {
      console.error(e);
    }
  }

  function speakText(text: string) {
    if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[#*_`]/g, '').slice(0, 400));
    utterance.lang = 'en-IN';
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  }

  function stopMediaTracks() {
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }

  function startSpeechRecognitionFallback() {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      notify('Microphone recording is not supported in this browser.', 'error');
      return;
    }
    let finalTranscript = '';
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      finalTranscript = '';
      setIsListening(true);
      notify('Listening... speak your order now.', 'success');
    };
    recognition.onerror = (event: any) => {
      setIsListening(false);
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        notify('Microphone permission blocked. Allow mic access in your browser address bar.', 'error');
      } else if (code === 'no-speech') {
        notify('No speech detected. Tap the mic and try again.', 'error');
      } else if (code === 'audio-capture') {
        notify('No microphone found. Check your audio input device.', 'error');
      } else if (code === 'network') {
        notify('Speech recognition network error. Please try again.', 'error');
      } else if (code !== 'aborted') {
        notify(`Voice input error (${code || 'unknown'}).`, 'error');
      }
    };
    recognition.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalTranscript += chunk;
        else interim += chunk;
      }
      const display = (finalTranscript + interim).trim();
      if (display) setInputMessage(display);
    };
    recognition.onend = () => {
      setIsListening(false);
      const cleaned = finalTranscript.trim();
      if (cleaned) {
        setInputMessage(cleaned);
        handleSendMessage(cleaned);
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (e: any) {
      setIsListening(false);
      notify(e?.message || 'Could not start microphone.', 'error');
    }
  }

  async function transcribeAudioBlob(blob: Blob) {
    if (blob.size < 200) {
      notify('Recording was too short. Tap the mic, speak your order, then tap again.', 'error');
      return;
    }
    setIsTranscribing(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Could not read recorded audio.'));
        reader.readAsDataURL(blob);
      });

      const res = await fetch('/api/audio/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: blob.type || 'audio/webm',
        }),
      });
      const data = await safeJson(res);
      if (!res.ok || data.error) {
        notify(data.error || 'Could not transcribe voice input.', 'error');
        return;
      }
      const transcript = String(data.text || '').trim();
      if (!transcript) {
        notify('Could not hear anything clearly. Please try again.', 'error');
        return;
      }
      setInputMessage(transcript);
      handleSendMessage(transcript);
    } catch (e: any) {
      notify(e?.message || 'Voice transcription failed. Please try again.', 'error');
    } finally {
      setIsTranscribing(false);
    }
  }

  async function toggleVoiceInput() {
    if (isTranscribing) return;

    if (isListening) {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        } else {
          recognitionRef.current?.stop();
        }
      } catch {
        stopMediaTracks();
        setIsListening(false);
      }
      return;
    }

    // Prefer MediaRecorder + server-side Gemini 3.5 Transcribe (reliable in all browsers & iframes)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      startSpeechRecognitionFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onerror = () => {
        stopMediaTracks();
        setIsListening(false);
        notify('Microphone recording error. Please try again.', 'error');
      };
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || chosenType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        stopMediaTracks();
        setIsListening(false);
        transcribeAudioBlob(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
      notify('Listening... speak your order, then tap the mic to send.', 'success');

      recordTimeoutRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 20000);
    } catch (err: any) {
      stopMediaTracks();
      setIsListening(false);
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        notify('Microphone permission blocked. Allow mic access in your browser address bar and try again.', 'error');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        notify('No microphone found. Please connect a microphone and try again.', 'error');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        notify('Microphone is busy in another app. Close it and try again.', 'error');
      } else if (name === 'SecurityError') {
        notify('Microphone access is blocked on this page. Open the app directly in a new tab over HTTPS.', 'error');
      } else {
        // Fallback to Web Speech API if MediaRecorder fails unexpectedly
        startSpeechRecognitionFallback();
      }
    }
  }

  async function handleSendMessage(textToSend?: string) {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isSending) return;

    const historyPayload = messages
      .filter((m) => !m.isOrderUpdate && typeof m.content === 'string' && m.content.trim())
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));
    const userMsgId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const assistantMsgId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: text },
      { id: assistantMsgId, role: 'assistant', content: '', toolTrace: [] }
    ]);
    if (!textToSend) setInputMessage('');
    setIsSending(true);

    const updateAssistant = (content: string, toolTrace: any[]) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? { ...m, content, toolTrace } : m))
      );
    };

    try {
      let activeToken = token || DEFAULT_TOKEN;
      if (activeToken !== DEFAULT_TOKEN) {
        const check = await fetch(`/api/profile?token=${encodeURIComponent(activeToken)}`).catch(() => null);
        if (check && check.status === 401) {
          activeToken = await ensureFreshBackendToken();
        }
      }

      const res = await fetch('/api/agent/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: historyPayload, userToken: activeToken })
      });

      if (!res.ok || !res.body) {
        const errData = await safeJson(res);
        throw new Error(errData?.error || `Streaming connection failed (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamedText = '';
      let liveTrace: any[] = [];

      const processChunk = (chunk: string) => {
        const lines = chunk.split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          let evt: any;
          try {
            evt = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          if (evt.type === 'tool_start') {
            liveTrace = [...liveTrace, { tool: evt.tool, args: evt.args, status: 'running' }];
          } else if (evt.type === 'tool_end') {
            const idx = [...liveTrace].reverse().findIndex(t => t.tool === evt.tool && t.status === 'running');
            if (idx >= 0) {
              const targetIdx = liveTrace.length - 1 - idx;
              liveTrace = liveTrace.map((t, i) =>
                i === targetIdx ? { ...t, result: evt.result, error: evt.error, status: evt.error ? 'error' : 'done' } : t
              );
            } else {
              liveTrace = [...liveTrace, { tool: evt.tool, args: evt.args, result: evt.result, error: evt.error, status: evt.error ? 'error' : 'done' }];
            }
          } else if (evt.type === 'text') {
            streamedText += evt.delta || '';
          } else if (evt.type === 'done') {
            streamedText = evt.reply || streamedText;
            if (Array.isArray(evt.toolTrace) && evt.toolTrace.length > 0) {
              liveTrace = evt.toolTrace.map((t: any) => ({ ...t, status: t.error ? 'error' : 'done' }));
            }
            speakText(streamedText);
          } else if (evt.type === 'error') {
            streamedText = evt.reply || `Error: ${evt.error}`;
          }

          updateAssistant(streamedText, liveTrace);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const part of parts) {
          processChunk(part);
        }
      }
      if (buffer.trim()) {
        processChunk(buffer);
      }

      if (!streamedText.trim()) {
        updateAssistant('I received an empty response. Please try asking again.', liveTrace);
      }

      fetchCart(activeToken);
      fetchOrders(activeToken);
    } catch (e: any) {
      updateAssistant(`Error communicating with Genie: ${e?.message || 'Unknown error'}`, []);
    } finally {
      setIsSending(false);
    }
  }

  async function handleAddToCart(dishId: string) {
    try {
      const { res, data } = await fetchWithSession('/api/cart/add', (activeToken) => ({
        token: activeToken,
        dishId,
        quantity: 1,
      }));
      if (!res.ok || data.error) {
        notify(data.error || 'Could not add item to cart.', 'error');
      } else if (Array.isArray(data?.items)) {
        setCart(data);
        setShowCartDrawer(true);
        const activeFbUser = getMatchingFirebaseUser();
        if (activeFbUser) {
          saveCartToFirestore(activeFbUser.uid, data).catch(() => {});
        }
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  async function handlePreviewOrder() {
    try {
      let { res, data, activeToken } = await fetchWithSession('/api/order/preview', (t) => ({
        token: t,
      }));
      // If server lost ephemeral cart after restart/cold start, replay current client cart once
      if (!res.ok && String(data?.error || '').toLowerCase().includes('cart is empty') && (cart?.items?.length || 0) > 0) {
        for (const item of cart.items) {
          const dishId = item?.dishId || item?.dish?.id;
          if (!dishId) continue;
          await fetch('/api/cart/add', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeToken}`,
            },
            body: JSON.stringify({ token: activeToken, dishId, quantity: item?.quantity || 1 }),
          });
        }
        const retried = await fetchWithSession('/api/order/preview', (t) => ({ token: t }));
        res = retried.res;
        data = retried.data;
      }
      if (!res.ok || data.error) {
        notify(data.error || 'Could not preview order.', 'error');
      } else {
        setOrderPreview(data);
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  async function handlePlaceOrder() {
    if (!orderPreview) return;
    try {
      const { res, data, activeToken } = await fetchWithSession('/api/order/place', (t) => ({
        token: t,
        confirmationId: orderPreview.confirmationId,
      }));
      if (!res.ok || data.error) {
        notify(data.error || 'Could not place order.', 'error');
      } else {
        notify("Order placed successfully! Tracking order status in real time.", 'success');
        setOrderPreview(null);
        setCart({ items: [] });
        setShowCartDrawer(false);
        if (data?.order?.id) {
          const activeFbUser = getMatchingFirebaseUser();
          const email = activeFbUser?.email || profile?.email || loadSavedProfile()?.email;
          if (activeToken !== DEFAULT_TOKEN && email) {
            persistLocalOrders(email, mergeOrders([data.order], orders));
          }
          if (activeFbUser) {
            firestoreOrderStatusRef.current.set(data.order.id, data.order.status || 'PLACED');
            firestoreOrdersListRef.current = mergeOrders([data.order], firestoreOrdersListRef.current);
            saveOrderToFirestore(activeFbUser.uid, data.order).catch(() => {});
            saveCartToFirestore(activeFbUser.uid, { items: [] }).catch(() => {});
          }
        }
        fetchOrders(activeToken);
        setActiveTab('orders');
      }
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  async function handleRunEvals() {
    setIsRunningEvals(true);
    try {
      const res = await fetch('/api/evals/run', { method: 'POST' });
      const data = await res.json();
      setEvalResult(data);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setIsRunningEvals(false);
    }
  }

  async function openMenu(restaurant: any) {
    setSelectedRestaurant(restaurant);
    try {
      const res = await fetch(`/api/restaurants/${restaurant.id}/menu`);
      const data = await res.json();
      setMenu(data);
    } catch (e) {
      console.error(e);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-xl border shadow-2xl flex items-center space-x-2 text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            onClick={() => setToast(null)}
            className="ml-2 text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Top Navbar */}
      <header className="bg-slate-900 border-b border-slate-800 px-4 lg:px-6 py-3 flex items-center justify-between gap-3 sticky top-0 z-50">
        <div className="flex items-center space-x-2 shrink-0">
          <div className="bg-emerald-500 px-2.5 py-1.5 rounded-xl text-slate-950 font-black flex items-center shadow-lg shadow-emerald-500/20 whitespace-nowrap">
            <Bot className="w-5 h-5 mr-1.5 shrink-0" />
            <span className="text-base lg:text-lg tracking-tight">Twiggy Genie</span>
          </div>
          <span className="hidden xl:inline-flex text-[11px] bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-500/20 font-medium whitespace-nowrap">
            MCP Enabled
          </span>
        </div>

        <nav className="flex items-center space-x-1 bg-slate-950/60 p-1 rounded-xl border border-slate-800 overflow-x-auto">
          <button
            onClick={() => setActiveTab('chat')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'chat' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>Genie Agent</span>
          </button>
          <button
            onClick={() => setActiveTab('restaurants')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'restaurants' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4 shrink-0" />
            <span>Restaurants</span>
          </button>
          <button
            onClick={() => setActiveTab('orders')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'orders' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>Orders ({orders.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('group')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'group' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Group Order</span>
          </button>
          <button
            onClick={() => setActiveTab('evals')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'evals' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>Evals</span>
          </button>
          <button
            onClick={() => setActiveTab('mcp')}
            className={`px-3 py-1.5 rounded-lg text-xs lg:text-sm font-medium transition-all flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'mcp' ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Terminal className="w-4 h-4 shrink-0" />
            <span>MCP</span>
          </button>
        </nav>

        <div className="flex items-center space-x-2 shrink-0">
          {!isLoggedIn ? (
            <button
              onClick={() => setShowAuthModal(true)}
              className="bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl border border-slate-700 flex items-center space-x-1.5 text-xs lg:text-sm font-medium text-slate-200 transition-all whitespace-nowrap"
              title="Sign in or create account"
            >
              <LogIn className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          ) : (
            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => setShowProfileModal(true)}
                className="bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl border border-slate-700 flex items-center space-x-1.5 text-xs lg:text-sm font-medium text-slate-200 transition-all whitespace-nowrap"
                title="View profile"
              >
                <User className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="hidden sm:inline max-w-[90px] truncate">{profile?.name || firebaseUser?.displayName || 'Account'}</span>
              </button>
              <button
                onClick={handleSignOut}
                className="bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-2 rounded-xl border border-rose-500/30 flex items-center space-x-1 text-xs font-medium text-rose-300 transition-all whitespace-nowrap"
                title="Log out"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">Logout</span>
              </button>
            </div>
          )}
          <button
            onClick={() => setShowCartDrawer(true)}
            className="relative bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl border border-slate-700 flex items-center space-x-1.5 transition-all whitespace-nowrap"
          >
            <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold text-xs lg:text-sm">
              ₹{(cart?.items || []).reduce((sum: number, i: any) => sum + (i?.dish?.price || 0) * (i?.quantity || 0), 0)}
            </span>
            {(cart?.items?.length || 0) > 0 && (
              <span className="absolute -top-2 -right-2 bg-emerald-500 text-slate-950 text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center">
                {(cart?.items || []).reduce((sum: number, i: any) => sum + (i?.quantity || 0), 0)}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 lg:p-6">
        {/* TAB 1: GENIE CHAT */}
        {activeTab === 'chat' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:h-[calc(100vh-120px)] lg:min-h-[520px]">
            {/* Chat Column */}
            <div className="lg:col-span-2 bg-slate-900/80 rounded-2xl border border-slate-800 flex flex-col min-h-[520px] lg:min-h-0 overflow-hidden shadow-2xl">
              <div className="shrink-0 bg-slate-900 px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="w-3 h-3 bg-emerald-500 rounded-full animate-pulse" />
                  <span className="font-semibold text-slate-200 text-sm">Genie Agent (MCP Tool-Calling)</span>
                </div>
                <div className="flex items-center space-x-3 text-xs text-slate-400">
                  {mealContext && (
                    <span className="hidden md:flex items-center bg-slate-800/80 border border-slate-700 px-2.5 py-1 rounded-full text-amber-300">
                      <CloudSun className="w-3.5 h-3.5 mr-1.5" />
                      {mealContext.mealPeriod} · {mealContext.weatherLabel}
                    </span>
                  )}
                  <button
                    onClick={() => setVoiceReplyEnabled((v) => !v)}
                    title={voiceReplyEnabled ? 'Disable spoken replies' : 'Enable spoken replies'}
                    className={`p-1.5 rounded-lg border transition-all ${
                      voiceReplyEnabled
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {voiceReplyEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Chat Message History */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5">
                {messages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-5 py-3.5 text-sm leading-relaxed shadow-lg ${
                        msg.isOrderUpdate
                          ? 'bg-emerald-950/70 text-emerald-200 border border-emerald-500/40'
                          : msg.role === 'user'
                          ? 'bg-emerald-600 text-white rounded-br-none'
                          : 'bg-slate-800/90 text-slate-200 border border-slate-700/60 rounded-bl-none'
                      }`}
                    >
                      <div className="whitespace-pre-wrap">
                        {msg.content || (isSending && idx === messages.length - 1 ? 'Thinking...' : '')}
                      </div>
                    </div>

                    {/* Live Tool Trace display */}
                    {msg.toolTrace && msg.toolTrace.length > 0 && (
                      <div className="mt-3 w-full max-w-[85%] bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs font-mono">
                        <div className="text-emerald-400 font-semibold mb-2 flex items-center">
                          <Terminal className="w-3.5 h-3.5 mr-1.5" />
                          Live MCP Tool Trace:
                        </div>
                        {msg.toolTrace.map((t, ti) => (
                          <div key={ti} className="text-slate-400 py-1.5 border-t border-slate-900 first:border-0">
                            <div className="flex items-center justify-between">
                              <span className="text-amber-400">⚡ {t.tool}</span>
                              {t.status === 'running' && <span className="text-sky-400 text-[10px]">running...</span>}
                              {t.status === 'done' && <span className="text-emerald-400 text-[10px]">done</span>}
                              {t.status === 'error' && <span className="text-rose-400 text-[10px]">blocked</span>}
                            </div>
                            {t.args && <div className="text-slate-500 truncate">args: {JSON.stringify(t.args)}</div>}
                            {t.error && <div className="text-rose-400/90">{t.error}</div>}
                            {t.result && <div className="text-emerald-500/80 truncate">result: {JSON.stringify(t.result).slice(0, 120)}...</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatScrollRef} />
              </div>

              {/* Contextual Time-of-Day, Weather & Hinglish Prompt Suggestions */}
              <div className="shrink-0 px-4 py-2.5 bg-slate-950/40 border-t border-slate-800 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap">
                  {mealContext ? `${mealContext.mealPeriod} picks:` : 'Try asking:'}
                </span>
                {(mealContext?.prompts || [
                  "Order something spicy under ₹300, no peanuts, vegetarian",
                  "Bhai dinner ke liye kuch spicy veg ₹350 ke andar order kar do",
                  "Find me Jain-friendly food in Mumbai"
                ]).slice(0, 3).map((prompt: string, pi: number) => (
                  <button
                    key={pi}
                    onClick={() => handleSendMessage(prompt)}
                    className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded-lg border border-slate-700 transition-all text-left"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Chat Input with Voice Ordering */}
              <div className="shrink-0 p-3.5 bg-slate-900 border-t border-slate-800 flex items-center space-x-2">
                <button
                  onClick={toggleVoiceInput}
                  disabled={isTranscribing}
                  title={isListening ? 'Stop recording & transcribe' : isTranscribing ? 'Transcribing audio...' : 'Voice ordering (English / Hinglish)'}
                  className={`p-3 rounded-xl border transition-all disabled:opacity-60 ${
                    isListening
                      ? 'bg-rose-500 text-white border-rose-400 animate-pulse'
                      : isTranscribing
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-emerald-500 hover:text-emerald-400'
                  }`}
                >
                  {isTranscribing ? <Loader2 className="w-4 h-4 animate-spin" /> : isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder={
                    isTranscribing
                      ? 'Transcribing your voice order...'
                      : isListening
                      ? 'Listening... tap mic again to send'
                      : 'Ask Genie in English or Hinglish, or tap the mic...'
                  }
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-all"
                />
                <button
                  onClick={() => handleSendMessage()}
                  disabled={isSending || !inputMessage.trim()}
                  className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 px-5 py-3 rounded-xl font-semibold flex items-center space-x-2 transition-all shadow-lg shadow-emerald-500/20"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Profile & Quick Cart Sidebar */}
            <div className="space-y-5 lg:overflow-y-auto lg:min-h-0 pr-1 overscroll-contain">
              <div className="bg-slate-900/80 rounded-2xl border border-slate-800 p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-slate-200 flex items-center">
                    <User className="w-5 h-5 mr-2 text-emerald-400" />
                    Active User Profile
                  </h3>
                  {isLoggedIn ? (
                    <button
                      onClick={handleSignOut}
                      className="text-xs text-slate-400 hover:text-rose-400 flex items-center space-x-1 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => setShowAuthModal(true)}
                      className="text-xs text-emerald-400 hover:underline font-medium"
                    >
                      Sign In / Up
                    </button>
                  )}
                </div>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">Dietary Preference</span>
                    <span className="text-emerald-400 font-medium capitalize">{profile?.diet || 'veg'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">Allergens Blocked</span>
                    <span className="text-rose-400 font-medium">{(profile?.allergens || []).join(', ') || 'None'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">Current City</span>
                    <span className="text-slate-200 font-medium">{profile?.city || 'Bengaluru'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-800">
                    <span className="text-slate-400">Budget Limit</span>
                    <span className="text-slate-200 font-medium">₹{profile?.budget ?? 500}</span>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-800">
                  <span className="text-xs text-slate-400 font-medium uppercase tracking-wider block mb-2">Switch Profile for Evals</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={async () => {
                        const res = await fetch('/api/eval/token', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 400 })
                        });
                        const data = await res.json();
                        setToken(data.token);
                        setProfile(data.profile);
                      }}
                      className="text-xs bg-slate-800 hover:bg-slate-700 py-2 px-3 rounded-lg border border-slate-700 text-left font-medium"
                    >
                      Veg + Peanut-free
                    </button>
                    <button
                      onClick={async () => {
                        const res = await fetch('/api/eval/token', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ diet: 'jain', allergens: ['dairy'], city: 'Mumbai', budget: 500 })
                        });
                        const data = await res.json();
                        setToken(data.token);
                        setProfile(data.profile);
                      }}
                      className="text-xs bg-slate-800 hover:bg-slate-700 py-2 px-3 rounded-lg border border-slate-700 text-left font-medium"
                    >
                      Jain + Dairy-free
                    </button>
                  </div>
                </div>
              </div>

              {/* Active Cart Summary */}
              <div className="bg-slate-900/80 rounded-2xl border border-slate-800 p-6 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-slate-200 flex items-center">
                    <ShoppingBag className="w-5 h-5 mr-2 text-emerald-400" />
                    Live Cart ({cart.items?.length || 0})
                  </h3>
                  <button
                    onClick={() => setShowCartDrawer(true)}
                    className="text-xs text-emerald-400 hover:underline"
                  >
                    View Full
                  </button>
                </div>

                {!(cart?.items?.length > 0) ? (
                  <p className="text-slate-500 text-sm text-center py-6">Your cart is empty.</p>
                ) : (
                  <div className="space-y-3">
                    {(cart?.items || []).map((item: any, ii: number) => (
                      <div key={ii} className="flex justify-between items-center text-sm py-1.5 border-b border-slate-800/60">
                        <div className="truncate pr-2">
                          <span className="font-medium text-slate-200">{item?.dish?.name || 'Dish'}</span>
                          <span className="text-slate-500 text-xs block">x{item?.quantity || 1}</span>
                        </div>
                        <span className="text-emerald-400 font-semibold">₹{(item?.dish?.price || 0) * (item?.quantity || 1)}</span>
                      </div>
                    ))}
                    <div className="pt-3 flex justify-between items-center font-bold">
                      <span>Total:</span>
                      <span className="text-emerald-400">
                        ₹{(cart?.items || []).reduce((sum: number, i: any) => sum + (i?.dish?.price || 0) * (i?.quantity || 0), 0)}
                      </span>
                    </div>
                    <button
                      onClick={handlePreviewOrder}
                      className="w-full mt-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 rounded-xl transition-all shadow-md shadow-emerald-500/20 text-sm"
                    >
                      Preview & Secure Order
                    </button>
                  </div>
                )}
              </div>

              {/* Preference Memory: Your Usual (G2) */}
              {orders.length > 0 && (
                <div className="bg-slate-900/80 rounded-2xl border border-emerald-500/20 p-5 shadow-xl space-y-3">
                  <div className="flex items-center space-x-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
                    <RotateCcw className="w-4 h-4" />
                    <span>Your Usual (Memory)</span>
                  </div>
                  <div className="text-xs text-slate-300">
                    <span className="font-semibold text-slate-100">{orders[orders.length - 1]?.restaurantName || 'Recent Restaurant'}</span>
                    <div className="text-slate-400 mt-0.5 truncate">
                      {(orders[orders.length - 1]?.items || []).map((i: any) => i?.dish?.name || 'Dish').join(', ')}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      handleSendMessage(
                        `Reorder my usual from ${orders[orders.length - 1]?.restaurantName || 'my last restaurant'} and show me the cart preview`
                      )
                    }
                    className="w-full bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 py-2 rounded-xl text-xs font-semibold transition-all"
                  >
                    Ask Genie for My Usual
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: RESTAURANTS & MENUS */}
        {activeTab === 'restaurants' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-slate-900 p-6 rounded-2xl border border-slate-800">
              <div className="flex items-center space-x-4 w-full md:w-auto">
                <div className="flex items-center space-x-2 bg-slate-950 border border-slate-800 px-4 py-2.5 rounded-xl">
                  <MapPin className="w-4 h-4 text-emerald-400" />
                  <select
                    value={searchCity}
                    onChange={(e) => {
                      setSearchCity(e.target.value);
                      setTimeout(fetchRestaurants, 50);
                    }}
                    className="bg-transparent text-sm text-slate-200 focus:outline-none cursor-pointer"
                  >
                    {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].map((c) => (
                      <option key={c} value={c} className="bg-slate-900 text-slate-200">{c}</option>
                    ))}
                  </select>
                </div>
                <div className="relative flex-1 md:w-80">
                  <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchRestaurants()}
                    placeholder="Search 120 restaurants or cuisines..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <button
                onClick={fetchRestaurants}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-6 py-3 rounded-xl font-semibold text-sm transition-all"
              >
                Search Restaurants
              </button>
            </div>

            {selectedRestaurant ? (
              <div className="space-y-6">
                <button
                  onClick={() => setSelectedRestaurant(null)}
                  className="text-sm text-emerald-400 hover:underline flex items-center space-x-1"
                >
                  ← Back to all restaurants
                </button>
                <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 flex justify-between items-center">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-100">{selectedRestaurant.name}</h2>
                    <p className="text-slate-400 text-sm mt-1">{selectedRestaurant.cuisine} • {selectedRestaurant.city} • ⭐ {selectedRestaurant.rating}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold ${selectedRestaurant.isOpen ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'}`}>
                    {selectedRestaurant.isOpen ? 'Open Now' : 'Closed'}
                  </span>
                </div>

                <h3 className="text-lg font-semibold text-slate-200">Menu ({menu?.dishes?.length || 0} items)</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {menu?.dishes?.map((dish: any) => (
                    <div key={dish.id} className="bg-slate-900/80 p-5 rounded-2xl border border-slate-800 flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between items-start mb-2">
                          <span className={`text-xs px-2 py-0.5 rounded font-medium ${
                            dish.vegType === 'egg'
                              ? 'bg-amber-500/10 text-amber-400'
                              : dish.isVeg
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : 'bg-rose-500/10 text-rose-400'
                          }`}>
                            {dish.vegType === 'egg' ? 'EGG' : dish.isVeg ? 'VEG' : 'NON-VEG'} {dish.isJain ? '• Jain' : ''}
                          </span>
                          <span className="text-emerald-400 font-bold text-lg">₹{dish.price}</span>
                        </div>
                        <h4 className="font-semibold text-slate-100">{dish.name}</h4>
                        <p className="text-slate-400 text-xs mt-1 line-clamp-2">{dish.description}</p>
                        {dish.allergens?.length > 0 && (
                          <div className="mt-2 text-xs text-amber-400">
                            Allergens: {dish.allergens.join(', ')}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => handleAddToCart(dish.id)}
                        disabled={!selectedRestaurant.isOpen}
                        className="mt-4 w-full bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 disabled:opacity-50 text-slate-200 py-2.5 rounded-xl font-semibold text-sm transition-all border border-slate-700 hover:border-emerald-500 flex items-center justify-center space-x-2"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add to Cart</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {restaurants.map((r: any) => (
                  <div
                    key={r.id}
                    onClick={() => openMenu(r)}
                    className="bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-emerald-500/50 p-6 rounded-2xl cursor-pointer transition-all shadow-lg flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex justify-between items-start mb-2">
                        <span className="text-xs bg-slate-800 text-slate-300 px-2.5 py-1 rounded-lg font-medium">{r.cuisine}</span>
                        <span className="text-amber-400 font-semibold text-sm">⭐ {r.rating}</span>
                      </div>
                      <h3 className="font-bold text-lg text-slate-100">{r.name}</h3>
                      <p className="text-slate-400 text-xs mt-1">{r.address}</p>
                    </div>
                    <div className="mt-6 pt-4 border-t border-slate-800/80 flex justify-between items-center text-xs">
                      <span className="text-slate-400">ETA: ~{r.deliveryEtaBase + 15} mins</span>
                      <span className={r.isOpen ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                        {r.isOpen ? 'Open' : 'Closed'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ORDERS & SIMULATOR */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 flex justify-between items-center">
              <div>
                <h2 className="text-xl font-bold text-slate-100">Active Orders & Live Simulator</h2>
                <p className="text-slate-400 text-sm mt-1">Orders automatically progress through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.</p>
              </div>
              <button
                onClick={() => fetchOrders()}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-4 py-2.5 rounded-xl text-sm font-medium border border-slate-700"
              >
                Refresh Orders
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="text-center py-20 bg-slate-900/40 rounded-2xl border border-slate-800">
                <Clock className="w-12 h-12 text-slate-600 mx-auto mb-4" />
                <p className="text-slate-400 font-medium">No active orders found.</p>
                <button
                  onClick={() => setActiveTab('restaurants')}
                  className="mt-4 bg-emerald-500 text-slate-950 font-semibold px-6 py-2.5 rounded-xl text-sm"
                >
                  Browse Restaurants & Order
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord: any) => (
                  <div key={ord.id} className="bg-slate-900/90 border border-slate-800 p-6 rounded-2xl shadow-xl space-y-4">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
                      <div>
                        <div className="flex items-center space-x-3">
                          <span className="font-mono text-emerald-400 font-bold">{ord.id}</span>
                          <span className="text-slate-400">•</span>
                          <span className="text-slate-200 font-semibold">{ord.restaurantName}</span>
                        </div>
                        <span className="text-slate-400 text-xs mt-1 block">Placed at {new Date(ord.createdAt).toLocaleTimeString()} • ETA: {ord.etaMinutes} mins</span>
                      </div>
                      <div className="flex items-center space-x-3">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold tracking-wide ${
                          ord.status === 'DELIVERED' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                          ord.status === 'CANCELLED' ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' :
                          'bg-amber-500/10 text-amber-400 border border-amber-500/20 animate-pulse'
                        }`}>
                          {ord.status}
                        </span>
                        {(ord.status === 'PLACED' || ord.status === 'ACCEPTED') && (
                          <button
                            onClick={async () => {
                              try {
                                const res = await fetch('/api/order/cancel', {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`
                                  },
                                  body: JSON.stringify({ orderId: ord.id, token })
                                });
                                const data = await res.json();
                                if (!res.ok) {
                                  if (res.status === 404 && firebaseUser && ord.source === 'firestore') {
                                    await updateOrderStatusInFirestore(firebaseUser.uid, ord.id, ord.status, 'CANCELLED', 0);
                                    firestoreOrderStatusRef.current.set(ord.id, 'CANCELLED');
                                    firestoreOrdersListRef.current = firestoreOrdersListRef.current.map((o) =>
                                      o.id === ord.id ? { ...o, status: 'CANCELLED', etaMinutes: 0 } : o
                                    );
                                    setOrders((prev) => prev.map((o) => (o.id === ord.id ? { ...o, status: 'CANCELLED', etaMinutes: 0 } : o)));
                                    notify(`Order ${ord.id} cancelled`, 'success');
                                  } else {
                                    notify(data.error || 'Could not cancel order', 'error');
                                  }
                                } else {
                                  const activeFbUser = getMatchingFirebaseUser();
                                  if (activeFbUser) {
                                    await updateOrderStatusInFirestore(activeFbUser.uid, ord.id, ord.status, 'CANCELLED', 0).catch(() => {});
                                    firestoreOrderStatusRef.current.set(ord.id, 'CANCELLED');
                                    firestoreOrdersListRef.current = firestoreOrdersListRef.current.map((o) =>
                                      o.id === ord.id ? { ...o, status: 'CANCELLED', etaMinutes: 0 } : o
                                    );
                                  }
                                  notify(`Order ${ord.id} cancelled`, 'success');
                                }
                                fetchOrders();
                              } catch (e: any) {
                                notify(e.message, 'error');
                              }
                            }}
                            className="bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 px-3 py-1 rounded-lg text-xs font-medium"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-slate-950/60 p-4 rounded-xl border border-slate-800/80">
                      <div>
                        <span className="text-slate-400 block text-xs mb-1">Items Ordered:</span>
                        {(ord?.items || []).map((i: any, ii: number) => (
                          <div key={ii} className="text-slate-200 flex justify-between py-0.5">
                            <span>{i?.dish?.name || 'Dish'} x{i?.quantity || 1}</span>
                            <span className="text-emerald-400">₹{(i?.dish?.price || 0) * (i?.quantity || 1)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-col justify-between text-right">
                        <div>
                          <span className="text-slate-400 block text-xs">Delivery Address:</span>
                          <span className="text-slate-200 text-xs font-medium">{ord.deliveryAddress}</span>
                        </div>
                        <div className="mt-2 font-bold text-emerald-400 text-base">
                          Total Paid: ₹{ord.total}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: EVALS & TESTS */}
        {activeTab === 'evals' && (
          <div className="space-y-6">
            <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 flex flex-col md:flex-row justify-between items-center gap-4">
              <div>
                <h2 className="text-xl font-bold text-slate-100">Automated Evals Suite (M6 Requirement)</h2>
                <p className="text-slate-400 text-sm mt-1">Runs 25 sample intents end-to-end testing guardrails, tool calls, and success rates.</p>
              </div>
              <button
                onClick={handleRunEvals}
                disabled={isRunningEvals}
                className="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold px-6 py-3 rounded-xl text-sm flex items-center space-x-2 transition-all shadow-lg shadow-emerald-500/20"
              >
                {isRunningEvals ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Award className="w-4 h-4" />}
                <span>{isRunningEvals ? 'Running Evals (25 intents)...' : 'Run Evals Suite'}</span>
              </button>
            </div>

            {evalResult && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800">
                    <span className="text-slate-400 text-xs block uppercase tracking-wider font-medium">Success Rate</span>
                    <span className="text-3xl font-black text-emerald-400 mt-1 block">{evalResult.successRate}</span>
                  </div>
                  <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800">
                    <span className="text-slate-400 text-xs block uppercase tracking-wider font-medium">Constraint Violations</span>
                    <span className="text-3xl font-black text-emerald-400 mt-1 block">{evalResult.constraintViolations}</span>
                  </div>
                  <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800">
                    <span className="text-slate-400 text-xs block uppercase tracking-wider font-medium">Avg Tool Calls</span>
                    <span className="text-3xl font-black text-slate-100 mt-1 block">{evalResult.averageToolCalls}</span>
                  </div>
                  <div className="bg-slate-900 p-5 rounded-2xl border border-slate-800">
                    <span className="text-slate-400 text-xs block uppercase tracking-wider font-medium">Avg Latency</span>
                    <span className="text-3xl font-black text-slate-100 mt-1 block">{evalResult.averageLatencyMs}ms</span>
                  </div>
                </div>

                <div className="bg-slate-900 rounded-2xl border border-slate-800 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-800 font-semibold text-slate-200">
                    Detailed Intent Results ({evalResult.totalEvaluated} evaluated)
                  </div>
                  <div className="divide-y divide-slate-800/60 max-h-96 overflow-y-auto">
                    {(evalResult?.results || []).map((r: any, ri: number) => (
                      <div key={ri} className="px-6 py-4 flex items-center justify-between text-sm">
                        <div>
                          <span className="font-medium text-slate-200 block">{r.intent}</span>
                          <span className="text-slate-500 text-xs">{r.notes || 'Passed all checks'}</span>
                        </div>
                        <div className="flex items-center space-x-4">
                          <span className="text-xs text-slate-400">{r.latencyMs}ms</span>
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${r.passed ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'}`}>
                            {r.passed ? 'PASSED' : 'FAILED'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB: GROUP ORDER (Shareable link + per-member guardrails + split bill) */}
        {activeTab === 'group' && (
          <GroupOrderPanel
            token={token}
            city={profile?.city || searchCity || 'Bengaluru'}
            defaultMemberName={profile?.name || 'Host'}
            restaurants={restaurants}
            initialGroupCode={initialGroupCode}
            notify={notify}
          />
        )}

        {/* TAB 5: MCP CONFIG */}
        {activeTab === 'mcp' && (
          <div className="space-y-6 max-w-3xl mx-auto">
            <div className="bg-slate-900 p-6 rounded-2xl border border-slate-800 space-y-4">
              <h2 className="text-xl font-bold text-slate-100 flex items-center">
                <Terminal className="w-5 h-5 mr-2 text-emerald-400" />
                MCP Server & Test Token Configuration
              </h2>
              <p className="text-slate-300 text-sm leading-relaxed">
                Twiggy exposes a remote Streamable HTTP / JSON-RPC Model Context Protocol (MCP) server at <code className="bg-slate-950 px-2 py-1 rounded text-emerald-400 font-mono">/mcp</code> authenticated per user via Bearer token.
              </p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Your Test Token for MCP Clients:</label>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    readOnly
                    value={token}
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm font-mono text-emerald-400"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(token);
                      notify("Token copied to clipboard!", 'success');
                    }}
                    className="bg-emerald-500 text-slate-950 font-semibold px-4 py-3 rounded-xl text-sm"
                  >
                    Copy Token
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-800 space-y-3">
                <h3 className="font-semibold text-slate-200">How to get a test token via API (Required Contract):</h3>
                <pre className="bg-slate-950 p-4 rounded-xl text-xs font-mono text-slate-300 overflow-x-auto">
{`POST /api/eval/token
Content-Type: application/json

{
  "diet": "veg",
  "allergens": ["peanuts"],
  "city": "Bengaluru",
  "budget": 500
}

Response:
{
  "token": "token_abc123"
}`}
                </pre>
              </div>

              <div className="pt-4 border-t border-slate-800 space-y-3">
                <h3 className="font-semibold text-slate-200">Available MCP Tools:</h3>
                <ul className="list-disc list-inside text-sm text-slate-300 space-y-1">
                  <li><code className="text-emerald-400 font-mono">search_restaurants</code></li>
                  <li><code className="text-emerald-400 font-mono">get_menu</code></li>
                  <li><code className="text-emerald-400 font-mono">add_to_cart</code></li>
                  <li><code className="text-emerald-400 font-mono">view_cart</code></li>
                  <li><code className="text-emerald-400 font-mono">preview_order</code> (returns secure confirmation ID)</li>
                  <li><code className="text-emerald-400 font-mono">place_order</code> (requires confirmation ID)</li>
                  <li><code className="text-emerald-400 font-mono">track_order</code></li>
                  <li><code className="text-emerald-400 font-mono">cancel_order</code></li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Cart Drawer Modal */}
      {showCartDrawer && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex justify-end">
          <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h2 className="text-lg font-bold text-slate-100 flex items-center">
                <ShoppingBag className="w-5 h-5 mr-2 text-emerald-400" />
                Your Live Cart
              </h2>
              <button
                onClick={() => {
                  setShowCartDrawer(false);
                  setOrderPreview(null);
                }}
                className="text-slate-400 hover:text-slate-200 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4">
              {!(cart?.items?.length > 0) ? (
                <div className="text-center py-20 text-slate-500">Your cart is empty</div>
              ) : (
                <>
                  {(cart?.items || []).map((item: any, ii: number) => (
                    <div key={ii} className="flex justify-between items-center bg-slate-950/60 p-4 rounded-xl border border-slate-800">
                      <div>
                        <h4 className="font-semibold text-slate-200 text-sm">{item?.dish?.name || 'Dish'}</h4>
                        <span className="text-slate-400 text-xs">Qty: {item?.quantity || 1}</span>
                      </div>
                      <span className="text-emerald-400 font-bold">₹{(item?.dish?.price || 0) * (item?.quantity || 1)}</span>
                    </div>
                  ))}

                  {orderPreview && (
                    <div className="bg-emerald-500/10 border border-emerald-500/30 p-4 rounded-xl space-y-2 mt-4 text-sm">
                      <div className="font-bold text-emerald-400 flex items-center">
                        <CheckCircle2 className="w-4 h-4 mr-1.5" />
                        Order Preview & Confirmation ID
                      </div>
                      <div className="text-xs font-mono text-slate-300 break-all">ID: {orderPreview.confirmationId}</div>
                      <div className="flex justify-between text-xs pt-2 border-t border-emerald-500/20">
                        <span className="text-slate-400">Subtotal:</span>
                        <span>₹{orderPreview.subtotal}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Delivery Fee:</span>
                        <span>₹{orderPreview.deliveryFee}</span>
                      </div>
                      <div className="flex justify-between font-bold text-emerald-400 pt-1">
                        <span>Total:</span>
                        <span>₹{orderPreview.total}</span>
                      </div>
                      {orderPreview.warnings?.length > 0 && (
                        <div className="text-amber-400 text-xs mt-2 bg-amber-500/10 p-2 rounded border border-amber-500/20">
                          {orderPreview.warnings.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {(cart?.items?.length || 0) > 0 && (
              <div className="pt-4 border-t border-slate-800 space-y-3">
                <div className="flex justify-between font-bold text-slate-100">
                  <span>Subtotal:</span>
                  <span className="text-emerald-400">
                    ₹{(cart?.items || []).reduce((sum: number, i: any) => sum + (i?.dish?.price || 0) * (i?.quantity || 0), 0)}
                  </span>
                </div>
                {!orderPreview ? (
                  <button
                    onClick={handlePreviewOrder}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-3 rounded-xl transition-all shadow-lg shadow-emerald-500/20"
                  >
                    Preview Order (Get Confirmation ID)
                  </button>
                ) : (
                  <button
                    onClick={handlePlaceOrder}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 rounded-xl transition-all shadow-lg shadow-emerald-500/20 animate-bounce"
                  >
                    Confirm & Place Order Now
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        profile={profile}
        isGoogleSynced={Boolean(getMatchingFirebaseUser())}
        isDemoAccount={token === DEFAULT_TOKEN}
        orderCount={orders.length}
        onSwitchAccount={() => setShowAuthModal(true)}
        onSignOut={handleSignOut}
      />
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={handleAuthenticated}
        notify={notify}
      />
    </div>
  );
}

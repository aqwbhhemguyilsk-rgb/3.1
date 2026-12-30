import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import ReactDOM from 'react-dom';
import {
  ArrowLeft,
  BarChart3,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  HardDrive,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Music,
  Navigation,
  Pencil,
  Plus,
  RefreshCcw,
  RotateCw,
  Search,
  Send,
  Settings,
  Smartphone,
  Smile,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {PhotoEditorModal} from './PhotoEditorModal';
import {StandardEmojiPicker} from './StandardEmojiPicker';
import {ToggleSwitch} from './ToggleSwitch';
import {buildOsmEmbedUrl} from './LocationViewerModal';
import {
  formatFileSize,
  formatMediaDuration,
  getCachedNativeAudio,
  getCachedNativeGallery,
  getNativeStorageRoots,
  hasNativeAudioPermission,
  hasNativeMediaPermission,
  isNativeAttachAvailable,
  listNativeDirectory,
  loadNativeAudio,
  loadNativeGallery,
  readNativeItemAsFile,
  requestNativeAttachPermissions,
  type NativeAudioItem,
  type NativeDirEntry,
  type NativeGalleryItem,
  type NativeStorageRoot,
} from '../services/attachMediaService';
import {hapticImpactLight, hapticSelection, pushBackHandler, triggerHaptic} from '../utils/native';
import {useSheetDragToDismiss} from '../utils/useSheetDragToDismiss';
import {
  classifyGeolocationError,
  ensureLocationPermission,
  ensureMediaPermissions,
  openAppPermissionSettings,
} from '../utils/permissions';

export type AttachSheetTab = 'gallery' | 'file' | 'music' | 'location' | 'poll';

export interface AttachPollPayload {
  question: string;
  options: string[];
  anonymous: boolean;
  multipleChoice: boolean;
  quiz: boolean;
  correctOptionIndex?: number;
  solution?: string;
}

export interface AttachSendItem {
  file: File;
  kind: 'photo' | 'video' | 'file' | 'audio';
  forceDocument: boolean;
}

interface ChatAttachAlertProps {
  open: boolean;
  initialTab?: AttachSheetTab;
  isChannel?: boolean;
  pollUnsupportedReason?: string;
  onClose: () => void;
  onSendItems: (items: AttachSendItem[], caption: string) => void;
  onSendLocation?: (lat: number, lng: number, accuracyRadius?: number) => Promise<void> | void;
  onSendLiveLocation?: (lat: number, lng: number, periodSec: number) => Promise<void> | void;
  onSendPoll?: (payload: AttachPollPayload) => Promise<void>;
  onNotify: (msg: string) => void;
}

interface WebPickedMedia {
  id: string;
  file: File;
  url: string;
  kind: 'photo' | 'video';
  duration: number;
}

function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  for (const t of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t;
    } catch {
      // continue
    }
  }
  return '';
}

function getFileIcon(name: string, mimeType: string) {
  const lower = name.toLowerCase();
  if (/\.(zip|rar|7z|tar|gz|bz2)$/.test(lower)) {
    return {Icon: FileArchive, color: 'text-amber-300', bg: 'bg-amber-500/15'};
  }
  if (/\.apk$/.test(lower)) {
    return {Icon: Smartphone, color: 'text-emerald-300', bg: 'bg-emerald-500/15'};
  }
  if (mimeType.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic|bmp|svg)$/.test(lower)) {
    return {Icon: FileImage, color: 'text-sky-300', bg: 'bg-sky-500/15'};
  }
  if (mimeType.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|3gp|m4v)$/.test(lower)) {
    return {Icon: FileVideo, color: 'text-violet-300', bg: 'bg-violet-500/15'};
  }
  if (mimeType.startsWith('audio/') || /\.(mp3|m4a|ogg|opus|wav|flac|aac)$/.test(lower)) {
    return {Icon: FileAudio, color: 'text-orange-300', bg: 'bg-orange-500/15'};
  }
  if (/\.(xls|xlsx|csv|ods)$/.test(lower)) {
    return {Icon: FileSpreadsheet, color: 'text-emerald-300', bg: 'bg-emerald-500/15'};
  }
  if (/\.(js|ts|tsx|jsx|json|xml|html|css|py|java|kt|c|cpp|sh|yml|yaml)$/.test(lower)) {
    return {Icon: FileCode, color: 'text-cyan-300', bg: 'bg-cyan-500/15'};
  }
  if (/\.(pdf|doc|docx|txt|md|rtf|odt)$/.test(lower)) {
    return {Icon: FileText, color: 'text-blue-300', bg: 'bg-blue-500/15'};
  }
  return {Icon: FileIcon, color: 'text-slate-300', bg: 'bg-white/10'};
}

function getFileExtBadge(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot >= name.length - 1) return 'FILE';
  return name.slice(dot + 1).toUpperCase().slice(0, 4);
}

export const ChatAttachAlert: React.FC<ChatAttachAlertProps> = ({
  open,
  initialTab = 'gallery',
  isChannel = false,
  pollUnsupportedReason,
  onClose,
  onSendItems,
  onSendLocation,
  onSendLiveLocation,
  onSendPoll,
  onNotify,
}) => {
  const isNative = useMemo(() => isNativeAttachAvailable(), []);
  const {sheetRef, backdropRef, dragHandleProps} = useSheetDragToDismiss({
    onClose,
    resetKey: open,
  });
  const [tab, setTab] = useState<AttachSheetTab>(initialTab);
  const [sendAsFile, setSendAsFile] = useState(false);
  const [caption, setCaption] = useState('');
  const [showCaptionEmoji, setShowCaptionEmoji] = useState(false);
  const captionInputRef = useRef<HTMLInputElement>(null);
  const [sendingSelection, setSendingSelection] = useState(false);

  // Gallery state
  const [galleryItems, setGalleryItems] = useState<NativeGalleryItem[]>([]);
  const [galleryAlbums, setGalleryAlbums] = useState<string[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<string>('');
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [galleryHasMore, setGalleryHasMore] = useState(false);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryPermDenied, setGalleryPermDenied] = useState(false);
  const [galleryPartialAccess, setGalleryPartialAccess] = useState(false);
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<string[]>([]);

  // Web fallback gallery picks
  const [webMediaItems, setWebMediaItems] = useState<WebPickedMedia[]>([]);
  const [selectedWebIds, setSelectedWebIds] = useState<string[]>([]);
  const webMediaInputRef = useRef<HTMLInputElement>(null);
  const anyFileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  // Audio state
  const [audioItems, setAudioItems] = useState<NativeAudioItem[]>([]);
  const [audioQuery, setAudioQuery] = useState('');
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioHasMore, setAudioHasMore] = useState(false);
  const [audioPermDenied, setAudioPermDenied] = useState(false);
  const [selectedAudioIds, setSelectedAudioIds] = useState<string[]>([]);

  // Location picker state
  const [locCoords, setLocCoords] = useState<{lat: number; lng: number; accuracy?: number} | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locPermDenied, setLocPermDenied] = useState(false);
  const [locSending, setLocSending] = useState(false);
  // Poll creator state
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAnonymous, setPollAnonymous] = useState(true);
  const [pollMultipleChoice, setPollMultipleChoice] = useState(false);
  const [pollQuiz, setPollQuiz] = useState(false);
  const [pollCorrectIndex, setPollCorrectIndex] = useState(0);
  const [pollSolution, setPollSolution] = useState('');
  const [pollSubmitting, setPollSubmitting] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);

  const [editingPhoto, setEditingPhoto] = useState<{
    source: 'gallery' | 'camera';
    file: File;
  } | null>(null);

  const fetchCurrentLocation = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocError('Геолокация не поддерживается на этом устройстве.');
      setLocPermDenied(false);
      setLocLoading(false);
      return;
    }
    setLocLoading(true);
    setLocError(null);
    setLocPermDenied(false);

    const perm = await ensureLocationPermission();
    if (perm !== 'granted') {
      setLocLoading(false);
      setLocPermDenied(perm === 'denied' || perm === 'permanently_denied');
      setLocError(
        perm === 'unavailable'
          ? 'Геолокация не поддерживается на этом устройстве.'
          : 'Нет доступа к геолокации. Разрешите доступ к местоположению в настройках.'
      );
      return;
    }

    const requestPos = (highAccuracy: boolean, timeoutMs: number, maximumAge: number) =>
      new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: highAccuracy,
          timeout: timeoutMs,
          maximumAge,
        });
      });

    try {
      let pos: GeolocationPosition;
      try {
        pos = await requestPos(true, 10000, 15000);
      } catch (firstErr) {
        const geoErr = firstErr as GeolocationPositionError;
        // On permission denied do not retry; on GPS timeout / indoor unavailability fall back to network/Wi-Fi location
        if (geoErr && geoErr.code === 1) {
          throw geoErr;
        }
        pos = await requestPos(false, 18000, 60000);
      }
      setLocCoords({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : undefined,
      });
      setLocError(null);
      setLocPermDenied(false);
    } catch (err) {
      const classified = classifyGeolocationError(err as GeolocationPositionError);
      setLocError(classified.message);
      setLocPermDenied(classified.denied);
    } finally {
      setLocLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || tab !== 'location') return;
    if (!locCoords && !locLoading && !locError) {
      void fetchCurrentLocation();
    }
  }, [open, tab, locCoords, locLoading, locError, fetchCurrentLocation]);

  const handleConfirmSendLocation = useCallback(async () => {
    if (!locCoords || !onSendLocation || locSending) return;
    setLocSending(true);
    try {
      await onSendLocation(locCoords.lat, locCoords.lng, locCoords.accuracy);
      onClose();
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Не удалось отправить геопозицию';
      onNotify(msg);
    } finally {
      setLocSending(false);
    }
  }, [locCoords, onSendLocation, locSending, onClose, onNotify]);

  const trimmedPollQuestion = pollQuestion.trim();
  const filledPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
  const canSubmitPoll =
    !pollSubmitting &&
    Boolean(onSendPoll) &&
    trimmedPollQuestion.length > 0 &&
    filledPollOptions.length >= 2 &&
    (!pollQuiz || (pollOptions[pollCorrectIndex]?.trim().length ?? 0) > 0);

  const handleTogglePollQuiz = (next: boolean) => {
    hapticSelection();
    setPollQuiz(next);
    if (next) {
      setPollMultipleChoice(false);
      if (!pollOptions[pollCorrectIndex]?.trim()) {
        const firstFilled = pollOptions.findIndex((o) => o.trim().length > 0);
        if (firstFilled >= 0) setPollCorrectIndex(firstFilled);
      }
    }
  };

  const handleAddPollOption = () => {
    if (pollOptions.length >= 10) return;
    hapticSelection();
    setPollOptions((prev) => [...prev, '']);
  };

  const handleRemovePollOption = (idx: number) => {
    if (pollOptions.length <= 2) return;
    hapticSelection();
    setPollOptions((prev) => prev.filter((_, i) => i !== idx));
    setPollCorrectIndex((prev) => {
      if (prev === idx) return 0;
      if (prev > idx) return prev - 1;
      return prev;
    });
  };

  const handleConfirmSendPoll = async () => {
    if (!onSendPoll || pollSubmitting) return;
    if (!trimmedPollQuestion) {
      setPollError('Введите вопрос');
      return;
    }
    if (filledPollOptions.length < 2) {
      setPollError('Добавьте минимум 2 варианта ответа');
      return;
    }
    if (pollQuiz && !pollOptions[pollCorrectIndex]?.trim()) {
      setPollError('Выберите правильный ответ для викторины');
      return;
    }

    let mappedCorrectIndex: number | undefined;
    const compactOptions: string[] = [];
    pollOptions.forEach((raw, idx) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      if (pollQuiz && idx === pollCorrectIndex) {
        mappedCorrectIndex = compactOptions.length;
      }
      compactOptions.push(cleaned);
    });
    if (pollQuiz && mappedCorrectIndex === undefined) {
      mappedCorrectIndex = 0;
    }

    triggerHaptic('light');
    setPollSubmitting(true);
    setPollError(null);
    try {
      await onSendPoll({
        question: trimmedPollQuestion,
        options: compactOptions,
        anonymous: isChannel ? true : pollAnonymous,
        multipleChoice: pollQuiz ? false : pollMultipleChoice,
        quiz: pollQuiz,
        correctOptionIndex: pollQuiz ? mappedCorrectIndex : undefined,
        solution: pollQuiz && pollSolution.trim() ? pollSolution.trim() : undefined,
      });
      onClose();
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Не удалось создать опрос');
    } finally {
      setPollSubmitting(false);
    }
  };

  // File browser state
  const [storageRoots, setStorageRoots] = useState<NativeStorageRoot[]>([]);
  const [dirPath, setDirPath] = useState<string | null>(null);
  const [dirParentPath, setDirParentPath] = useState<string | null>(null);
  const [dirTitle, setDirTitle] = useState<string>('');
  const [dirEntries, setDirEntries] = useState<NativeDirEntry[]>([]);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [selectedFileUris, setSelectedFileUris] = useState<Map<string, NativeDirEntry>>(
    () => new Map()
  );

  // Tile live camera preview state
  const tileVideoRef = useRef<HTMLVideoElement>(null);
  const tileStreamRef = useRef<MediaStream | null>(null);
  const [tileCamActive, setTileCamActive] = useState(false);
  const [camFacing, setCamFacing] = useState<'environment' | 'user'>('environment');

  // Fullscreen in-app camera overlay state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [camMode, setCamMode] = useState<'photo' | 'video'>('photo');
  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [camSwitching, setCamSwitching] = useState(false);
  const [camRecording, setCamRecording] = useState(false);
  const [camRecordSec, setCamRecordSec] = useState(0);
  const [capturedMedia, setCapturedMedia] = useState<{
    file: File;
    url: string;
    kind: 'photo' | 'video';
  } | null>(null);
  const [captureCaption, setCaptureCaption] = useState('');
  const [showCaptureEmoji, setShowCaptureEmoji] = useState(false);
  const captureCaptionRef = useRef<HTMLInputElement>(null);

  const fullVideoRef = useRef<HTMLVideoElement>(null);
  const fullStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Stop helpers
  const stopTileCamera = useCallback(() => {
    const s = tileStreamRef.current;
    tileStreamRef.current = null;
    if (s) {
      for (const track of s.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (tileVideoRef.current) {
      tileVideoRef.current.srcObject = null;
    }
    setTileCamActive(false);
  }, []);

  const stopFullCamera = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    const s = fullStreamRef.current;
    fullStreamRef.current = null;
    if (s) {
      for (const track of s.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    if (fullVideoRef.current) {
      fullVideoRef.current.srcObject = null;
    }
    setCamReady(false);
    setCamRecording(false);
    setCamRecordSec(0);
  }, []);

  const clearCapturedMedia = useCallback(() => {
    setCapturedMedia((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setCaptureCaption('');
    setShowCaptureEmoji(false);
  }, []);

  const clearWebMedia = useCallback(() => {
    setWebMediaItems((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.url);
      return [];
    });
    setSelectedWebIds([]);
  }, []);

  // Reset state when opening / closing
  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setSendAsFile(false);
      setCaption('');
      setShowCaptionEmoji(false);
      setAlbumMenuOpen(false);
      setSelectedGalleryIds([]);
      setSelectedAudioIds([]);
      setSelectedFileUris(new Map());
      setLocError(null);
      setLocPermDenied(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAnonymous(true);
      setPollMultipleChoice(false);
      setPollQuiz(false);
      setPollCorrectIndex(0);
      setPollSolution('');
      setPollSubmitting(false);
      setPollError(null);
      setDirPath(null);
      setDirParentPath(null);
      setDirTitle('');
      setDirEntries([]);
      setDirError(null);
      setCameraOpen(false);
      setCamError(null);
      clearCapturedMedia();
      if (isNative) {
        setStorageRoots(getNativeStorageRoots());
        const cg = getCachedNativeGallery();
        if (cg) {
          setGalleryItems(cg.items);
          setGalleryAlbums(cg.albums);
          setGalleryHasMore(cg.hasMore);
          setGalleryPartialAccess(cg.partialAccess);
        }
        const ca = getCachedNativeAudio();
        if (ca) {
          setAudioItems(ca.items);
          setAudioHasMore(ca.hasMore);
        }
      }
    } else {
      stopTileCamera();
      stopFullCamera();
      clearCapturedMedia();
      clearWebMedia();
    }
  }, [
    open,
    initialTab,
    isNative,
    stopTileCamera,
    stopFullCamera,
    clearCapturedMedia,
    clearWebMedia,
  ]);

  // Android back button integration
  useEffect(() => {
    if (!open) return;
    return pushBackHandler(() => {
      if (cameraOpen) {
        if (capturedMedia) {
          clearCapturedMedia();
        } else {
          stopFullCamera();
          setCameraOpen(false);
        }
        return true;
      }
      if (albumMenuOpen) {
        setAlbumMenuOpen(false);
        return true;
      }
      if (tab === 'file' && dirPath) {
        if (dirParentPath) {
          void openNativeFolder(dirParentPath, dirParentPath.split('/').pop() || 'Папка');
        } else {
          setDirPath(null);
          setDirParentPath(null);
          setDirEntries([]);
          setDirError(null);
        }
        return true;
      }
      onClose();
      return true;
    });
  });

  // Load native gallery
  const fetchGalleryPage = useCallback(
    async (offset: number, albumFilter: string, askPermissionIfMissing: boolean) => {
      if (!isNative) return;
      if (!hasNativeMediaPermission()) {
        if (!askPermissionIfMissing) {
          setGalleryPermDenied(true);
          return;
        }
        const perm = await requestNativeAttachPermissions(false);
        if (!perm.hasMedia && !perm.granted) {
          setGalleryPermDenied(true);
          return;
        }
      }
      setGalleryPermDenied(false);
      setGalleryLoading(true);
      try {
        const res = await loadNativeGallery(offset, 48, albumFilter);
        if (res.error === 'permission_denied') {
          setGalleryPermDenied(true);
          return;
        }
        setGalleryPartialAccess(res.partialAccess);
        setGalleryHasMore(res.hasMore);
        if (res.albums.length > 0 || !albumFilter) {
          setGalleryAlbums(res.albums);
        }
        setGalleryItems((prev) => {
          if (offset === 0) return res.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
        });
      } finally {
        setGalleryLoading(false);
      }
    },
    [isNative]
  );

  // Load native audio
  const fetchAudioPage = useCallback(
    async (offset: number, query: string, askPermissionIfMissing: boolean) => {
      if (!isNative) return;
      if (!hasNativeAudioPermission()) {
        if (!askPermissionIfMissing) {
          setAudioPermDenied(true);
          return;
        }
        const perm = await requestNativeAttachPermissions(true);
        if (!perm.hasAudio && !perm.granted) {
          setAudioPermDenied(true);
          return;
        }
      }
      setAudioPermDenied(false);
      setAudioLoading(true);
      try {
        const res = await loadNativeAudio(offset, 60, query);
        if (res.error === 'permission_denied') {
          setAudioPermDenied(true);
          return;
        }
        setAudioHasMore(res.hasMore);
        setAudioItems((prev) => {
          if (offset === 0) return res.items;
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
        });
      } finally {
        setAudioLoading(false);
      }
    },
    [isNative]
  );

  // Trigger gallery load when sheet opens on gallery tab
  useEffect(() => {
    if (!open || !isNative || tab !== 'gallery') return;
    void fetchGalleryPage(0, selectedAlbum, true);
  }, [open, isNative, tab, selectedAlbum, fetchGalleryPage]);

  // Trigger audio load when switching to music tab (with search debounce)
  useEffect(() => {
    if (!open || !isNative || tab !== 'music') return;
    const timer = window.setTimeout(() => {
      void fetchAudioPage(0, audioQuery, true);
    }, audioQuery ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [open, isNative, tab, audioQuery, fetchAudioPage]);

  // Lightweight inline camera preview in first gallery tile (when permission is already granted)
  useEffect(() => {
    if (!open || tab !== 'gallery' || cameraOpen) {
      stopTileCamera();
      return;
    }
    let cancelled = false;
    const maybeStartTilePreview = async () => {
      if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) return;
      // Avoid surprising OS permission popups on paperclip tap — only auto-stream if already granted
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (status.state !== 'granted') return;
        } else if (isNative) {
          // On older WebViews without Permissions API, keep tile static until tapped
          return;
        }
      } catch {
        if (isNative) return;
      }

      if (cancelled) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: camFacing}, width: {ideal: 480}, height: {ideal: 480}},
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        tileStreamRef.current = stream;
        if (tileVideoRef.current) {
          tileVideoRef.current.srcObject = stream;
          await tileVideoRef.current.play().catch(() => {});
        }
        setTileCamActive(true);
      } catch {
        setTileCamActive(false);
      }
    };
    void maybeStartTilePreview();
    return () => {
      cancelled = true;
      stopTileCamera();
    };
  }, [open, tab, cameraOpen, camFacing, isNative, stopTileCamera]);

  // Open camera stream helper (supports smooth switch between rear/front)
  const startFullCameraStream = useCallback(
    async (facing: 'environment' | 'user', withAudio: boolean) => {
      stopFullCamera();
      setCamError(null);
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setCamError('Камера недоступна в этом окне.');
        return;
      }

      const perm = await ensureMediaPermissions({video: true, audio: withAudio});
      if (perm === 'denied' || perm === 'permanently_denied') {
        setCamError(
          perm === 'permanently_denied'
            ? 'Доступ к камере заблокирован в настройках приложения.'
            : 'Нужен доступ к камере для съёмки.'
        );
        return;
      }

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: {exact: facing},
            width: {ideal: 1280},
            height: {ideal: 960},
          },
          audio: withAudio,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {facingMode: {ideal: facing}},
            audio: withAudio,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: withAudio,
            });
          } catch {
            setCamError('Не удалось запустить камеру. Проверьте разрешения.');
            return;
          }
        }
      }

      fullStreamRef.current = stream;
      if (fullVideoRef.current) {
        fullVideoRef.current.srcObject = stream;
        await fullVideoRef.current.play().catch(() => {});
      }
      setCamReady(true);
    },
    [stopFullCamera]
  );

  // Start fullscreen camera when opened (or mode/facing changed)
  useEffect(() => {
    if (!cameraOpen || capturedMedia) return;
    void startFullCameraStream(camFacing, camMode === 'video');
    return () => {
      stopFullCamera();
    };
  }, [cameraOpen, camFacing, camMode, capturedMedia, startFullCameraStream, stopFullCamera]);

  const handleOpenFullCamera = () => {
    hapticImpactLight();
    stopTileCamera();
    setCamMode('photo');
    clearCapturedMedia();
    setCameraOpen(true);
  };

  const handleSwitchCamera = async () => {
    if (camSwitching || camRecording) return;
    hapticSelection();
    setCamSwitching(true);
    setCamFacing((prev) => (prev === 'environment' ? 'user' : 'environment'));
    window.setTimeout(() => setCamSwitching(false), 320);
  };

  const handleTakePhoto = () => {
    const video = fullVideoRef.current;
    if (!video || !camReady || video.videoWidth <= 0) return;
    triggerHaptic('medium');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (camFacing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo_${Date.now()}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        const url = URL.createObjectURL(file);
        stopFullCamera();
        setCapturedMedia({file, url, kind: 'photo'});
      },
      'image/jpeg',
      0.92
    );
  };

  const handleToggleVideoRecord = () => {
    if (camRecording) {
      triggerHaptic('light');
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setCamRecording(false);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      return;
    }

    const stream = fullStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      onNotify('Запись видео не поддерживается в этом браузере.');
      return;
    }

    triggerHaptic('medium');
    recordChunksRef.current = [];
    const mimeType = pickSupportedVideoMimeType();
    try {
      let rec: MediaRecorder;
      if (mimeType) {
        try {
          rec = new MediaRecorder(stream, {mimeType});
        } catch {
          rec = new MediaRecorder(stream);
        }
      } else {
        rec = new MediaRecorder(stream);
      }
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };
      rec.onstop = () => {
        const finalType = rec.mimeType || mimeType || 'video/mp4';
        const ext = finalType.includes('webm') ? 'webm' : 'mp4';
        const blob = new Blob(recordChunksRef.current, {type: finalType});
        recordChunksRef.current = [];
        if (blob.size < 1000) return;
        const file = new File([blob], `video_${Date.now()}.${ext}`, {
          type: finalType,
          lastModified: Date.now(),
        });
        const url = URL.createObjectURL(file);
        stopFullCamera();
        setCapturedMedia({file, url, kind: 'video'});
      };
      recorderRef.current = rec;
      rec.start(250);
      setCamRecordSec(0);
      setCamRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setCamRecordSec((s) => s + 1);
      }, 1000);
    } catch {
      onNotify('Не удалось начать запись видео.');
    }
  };

  const handleSendCaptured = () => {
    if (!capturedMedia) return;
    hapticImpactLight();
    const item: AttachSendItem = {
      file: capturedMedia.file,
      kind: capturedMedia.kind,
      forceDocument: sendAsFile,
    };
    const cap = captureCaption.trim();
    clearCapturedMedia();
    stopFullCamera();
    setCameraOpen(false);
    onClose();
    onSendItems([item], cap);
  };

  // Native folder browser
  const openNativeFolder = useCallback(
    async (target: string, label: string) => {
      if (!isNative) {
        anyFileInputRef.current?.click();
        return;
      }
      setDirLoading(true);
      setDirError(null);
      setDirTitle(label);
      try {
        const res = await listNativeDirectory(target);
        if (res.error) {
          setDirError(
            res.error === 'forbidden'
              ? 'Нет доступа к этой папке. Используйте «Выбрать из проводника».'
              : 'Не удалось открыть папку.'
          );
          setDirEntries([]);
          return;
        }
        setDirPath(res.path || target);
        setDirParentPath(res.parentPath ?? null);
        setDirEntries(res.entries);
      } finally {
        setDirLoading(false);
      }
    },
    [isNative]
  );

  // Selection toggles
  const toggleGallerySelect = (id: string) => {
    hapticSelection();
    setSelectedGalleryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleWebSelect = (id: string) => {
    hapticSelection();
    setSelectedWebIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAudioSelect = (id: string) => {
    hapticSelection();
    setSelectedAudioIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleFileEntrySelect = (entry: NativeDirEntry) => {
    hapticSelection();
    setSelectedFileUris((prev) => {
      const next = new Map(prev);
      if (next.has(entry.uri)) {
        next.delete(entry.uri);
      } else {
        next.set(entry.uri, entry);
      }
      return next;
    });
  };

  // Web picker handlers (keeps user inside sheet on Gallery tab!)
  const handleWebGalleryPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    const added: WebPickedMedia[] = files.map((file, i) => ({
      id: `w_${Date.now()}_${i}_${file.name}`,
      file,
      url: URL.createObjectURL(file),
      kind: file.type.startsWith('video/') ? 'video' : 'photo',
      duration: 0,
    }));
    setWebMediaItems((prev) => [...added, ...prev]);
    setSelectedWebIds((prev) => [...prev, ...added.map((x) => x.id)]);
  };

  const handleAnyFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    const items: AttachSendItem[] = files.map((file) => ({
      file,
      kind: 'file',
      forceDocument: true,
    }));
    const cap = caption.trim();
    onClose();
    onSendItems(items, cap);
  };

  const handleAudioFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    const items: AttachSendItem[] = files.map((file) => ({
      file,
      kind: 'audio',
      forceDocument: true,
    }));
    const cap = caption.trim();
    onClose();
    onSendItems(items, cap);
  };

  const totalSelectedCount =
    tab === 'gallery'
      ? isNative
        ? selectedGalleryIds.length
        : selectedWebIds.length
      : tab === 'music'
        ? selectedAudioIds.length
        : selectedFileUris.size;

  const canEditSingleGalleryPhoto = useMemo(() => {
    if (tab !== 'gallery' || totalSelectedCount !== 1) return false;
    if (isNative) {
      const id = selectedGalleryIds[0];
      return galleryItems.find((x) => x.id === id)?.kind === 'photo';
    }
    const id = selectedWebIds[0];
    return webMediaItems.find((x) => x.id === id)?.kind === 'photo';
  }, [tab, totalSelectedCount, isNative, selectedGalleryIds, galleryItems, selectedWebIds, webMediaItems]);

  const handleOpenGalleryEditor = async () => {
    if (!canEditSingleGalleryPhoto) return;
    hapticSelection();
    try {
      let file: File | null = null;
      if (isNative) {
        const meta = galleryItems.find((x) => x.id === selectedGalleryIds[0]);
        if (meta && meta.kind === 'photo') {
          file = await readNativeItemAsFile(meta.uri, meta.name, meta.mimeType);
        }
      } else {
        const meta = webMediaItems.find((x) => x.id === selectedWebIds[0]);
        if (meta && meta.kind === 'photo') {
          file = meta.file;
        }
      }
      if (file) {
        setEditingPhoto({source: 'gallery', file});
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось открыть фото в редакторе');
    }
  };

  const handleConfirmSend = async () => {
    if (sendingSelection || totalSelectedCount === 0) return;
    setSendingSelection(true);
    hapticImpactLight();
    try {
      const toSend: AttachSendItem[] = [];
      if (tab === 'gallery') {
        if (isNative) {
          const byId = new Map(galleryItems.map((x) => [x.id, x]));
          for (const id of selectedGalleryIds) {
            const meta = byId.get(id);
            if (!meta) continue;
            const file = await readNativeItemAsFile(meta.uri, meta.name, meta.mimeType);
            toSend.push({
              file,
              kind: sendAsFile ? 'file' : meta.kind,
              forceDocument: sendAsFile,
            });
          }
        } else {
          const byId = new Map(webMediaItems.map((x) => [x.id, x]));
          for (const id of selectedWebIds) {
            const meta = byId.get(id);
            if (!meta) continue;
            toSend.push({
              file: meta.file,
              kind: sendAsFile ? 'file' : meta.kind,
              forceDocument: sendAsFile,
            });
          }
        }
      } else if (tab === 'music') {
        const byId = new Map(audioItems.map((x) => [x.id, x]));
        for (const id of selectedAudioIds) {
          const meta = byId.get(id);
          if (!meta) continue;
          const file = await readNativeItemAsFile(meta.uri, meta.name, meta.mimeType);
          toSend.push({file, kind: 'audio', forceDocument: true});
        }
      } else if (tab === 'file') {
        for (const entry of selectedFileUris.values()) {
          const file = await readNativeItemAsFile(entry.uri, entry.name, entry.mimeType);
          toSend.push({file, kind: 'file', forceDocument: true});
        }
      }

      if (toSend.length === 0) return;
      const cap = caption.trim();
      onClose();
      onSendItems(toSend, cap);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Не удалось прочитать выбранный файл'
      );
    } finally {
      setSendingSelection(false);
    }
  };

  if (!open) return null;

  const extraSdRoots = storageRoots.filter((r) => r.id.startsWith('sdcard'));

  const content = (
    <div
      className="fixed inset-0 z-[90] flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Прикрепить"
    >
      {/* Hidden native fallback file inputs (never triggered automatically on paperclip tap) */}
      <input
        ref={webMediaInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        onChange={handleWebGalleryPicked}
        className="hidden"
      />
      <input
        ref={anyFileInputRef}
        type="file"
        multiple
        onChange={handleAnyFilesPicked}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={handleAudioFilesPicked}
        className="hidden"
      />

      {/* Backdrop */}
      <button
        ref={backdropRef}
        type="button"
        aria-label="Закрыть меню вложений"
        onClick={onClose}
        className="fixed inset-0 bg-black/38 backdrop-blur-[5px] transition-opacity cursor-default"
      />

      {/* Floating Liquid Glass Sheet */}
      <div
        ref={sheetRef}
        className="luna-attach-sheet relative z-10 mx-2 mb-2 flex h-[80dvh] max-h-[740px] w-[calc(100%-16px)] max-w-2xl flex-col overflow-hidden rounded-[32px] border border-white/[0.22] bg-gradient-to-b from-white/[0.14] via-[#0c1220]/42 to-[#070b14]/62 shadow-[inset_0_1px_1px_rgba(255,255,255,0.36),inset_0_-1px_1px_rgba(255,255,255,0.1),0_24px_70px_rgba(0,0,0,0.52)] backdrop-blur-3xl sm:mx-auto sm:mb-4 sm:w-full safe-pb animate-modal-in"
      >
        {/* Specular top glass edge sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/55 to-transparent"
        />

        {/* Drag handle */}
        <div
          {...dragHandleProps}
          role="button"
          tabIndex={-1}
          aria-label="Потяните вниз, чтобы закрыть"
          className="group flex shrink-0 justify-center pt-2.5 pb-2 touch-none select-none cursor-grab active:cursor-grabbing"
        >
          <div className="h-[4px] w-10 rounded-full bg-white/40 shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-all duration-150 group-active:scale-x-110 group-active:bg-white/65" />
        </div>

        {/* Header */}
        <div className="relative flex shrink-0 items-center justify-between gap-2 px-4 pb-3 pt-0.5">
          {tab === 'gallery' ? (
            <div className="flex min-w-0 items-center gap-2">
              {isNative && galleryAlbums.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setAlbumMenuOpen((v) => !v)}
                  className="tap-bounce flex max-w-[190px] items-center gap-1.5 rounded-full border border-white/[0.22] bg-white/[0.14] px-3.5 py-1.5 text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] backdrop-blur-xl transition-colors hover:bg-white/[0.2] cursor-pointer"
                >
                  <span className="truncate">{selectedAlbum || 'Все медиа'}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-white/80 transition-transform ${
                      albumMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              ) : (
                <h2 className="pl-1 text-[17px] font-semibold tracking-tight text-white drop-shadow-sm">
                  Галерея
                </h2>
              )}

              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setSendAsFile((v) => !v);
                }}
                className={`tap-bounce flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium backdrop-blur-xl transition-all cursor-pointer ${
                  sendAsFile
                    ? 'border-white/90 bg-white/[0.9] text-[#0b1120] shadow-[0_4px_16px_rgba(255,255,255,0.28),inset_0_1px_0_rgba(255,255,255,1)]'
                    : 'border-white/[0.22] bg-white/[0.12] text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] hover:bg-white/[0.18]'
                }`}
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                    sendAsFile
                      ? 'border-[#0b1120]/30 bg-[#0b1120] text-white'
                      : 'border-white/50'
                  }`}
                >
                  {sendAsFile && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span>Без сжатия</span>
              </button>
            </div>
          ) : tab === 'file' ? (
            <div className="flex min-w-0 items-center gap-2.5">
              {dirPath ? (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    if (dirParentPath) {
                      void openNativeFolder(
                        dirParentPath,
                        dirParentPath.split('/').pop() || 'Папка'
                      );
                    } else {
                      setDirPath(null);
                      setDirParentPath(null);
                      setDirEntries([]);
                      setDirError(null);
                    }
                  }}
                  className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] backdrop-blur-xl hover:bg-white/[0.22] cursor-pointer"
                  aria-label="Назад"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : null}
              <div className="min-w-0 pl-0.5">
                <h2 className="truncate text-[17px] font-semibold tracking-tight text-white drop-shadow-sm">
                  {dirPath ? dirTitle || 'Папка' : 'Файлы'}
                </h2>
                {dirPath && (
                  <p className="truncate text-[11px] text-white/60">{dirPath}</p>
                )}
              </div>
            </div>
          ) : tab === 'location' ? (
            <h2 className="pl-1 text-[17px] font-semibold tracking-tight text-white drop-shadow-sm">
              Геопозиция
            </h2>
          ) : tab === 'poll' ? (
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="pl-1 text-[17px] font-semibold tracking-tight text-white drop-shadow-sm">
                {pollQuiz ? 'Викторина' : 'Опрос'}
              </h2>
              {!pollUnsupportedReason && (
                <button
                  type="button"
                  onClick={() => handleTogglePollQuiz(!pollQuiz)}
                  className={`tap-bounce flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium backdrop-blur-xl transition-all cursor-pointer ${
                    pollQuiz
                      ? 'border-white/90 bg-white/[0.9] text-[#0b1120] shadow-[0_4px_16px_rgba(255,255,255,0.28),inset_0_1px_0_rgba(255,255,255,1)]'
                      : 'border-white/[0.22] bg-white/[0.12] text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] hover:bg-white/[0.18]'
                  }`}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>Режим викторины</span>
                </button>
              )}
            </div>
          ) : (
            <h2 className="pl-1 text-[17px] font-semibold tracking-tight text-white drop-shadow-sm">
              Музыка
            </h2>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.14] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.32)] backdrop-blur-xl hover:bg-white/[0.22] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Album dropdown */}
          {albumMenuOpen && tab === 'gallery' && (
            <div className="absolute left-4 top-12 z-30 max-h-60 w-56 overflow-y-auto rounded-[22px] border border-white/[0.22] bg-[#0c1220]/75 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_18px_40px_rgba(0,0,0,0.5)] backdrop-blur-3xl tg-scroll">
              <button
                type="button"
                onClick={() => {
                  setSelectedAlbum('');
                  setAlbumMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-left text-[13.5px] cursor-pointer ${
                  !selectedAlbum
                    ? 'bg-white/[0.88] text-[#0b1120] font-semibold'
                    : 'text-white/90 hover:bg-white/[0.12]'
                }`}
              >
                <span className="truncate">Все медиа</span>
                {!selectedAlbum && <Check className="h-4 w-4 shrink-0" />}
              </button>
              {galleryAlbums.map((album) => (
                <button
                  key={album}
                  type="button"
                  onClick={() => {
                    setSelectedAlbum(album);
                    setAlbumMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-left text-[13.5px] cursor-pointer ${
                    selectedAlbum === album
                      ? 'bg-white/[0.88] text-[#0b1120] font-semibold'
                      : 'text-white/90 hover:bg-white/[0.12]'
                  }`}
                >
                  <span className="truncate">{album}</span>
                  {selectedAlbum === album && <Check className="h-4 w-4 shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable Body (scrolls behind the floating glass dock!) */}
        <div
          className={`min-h-0 flex-1 overflow-y-auto tg-scroll ${
            totalSelectedCount > 0 ? 'pb-36' : 'pb-24'
          }`}
        >
          {/* ===================== TAB: GALLERY ===================== */}
          {tab === 'gallery' && (
            <div className="px-2.5 pt-0.5">
              {galleryPartialAccess && isNative && (
                <div className="mb-2.5 flex items-center justify-between gap-2 rounded-2xl border border-white/[0.2] bg-white/[0.1] px-3.5 py-2.5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]">
                  <span className="text-[12px] text-white/90">
                    Доступ только к выбранным фото и видео
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchGalleryPage(0, selectedAlbum, true)}
                    className="shrink-0 rounded-full bg-white/[0.9] px-3 py-1 text-[11.5px] font-semibold text-[#0b1120] shadow-sm cursor-pointer"
                  >
                    Выбрать ещё
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                {/* FIRST TILE: LIVE CAMERA */}
                <div className="relative aspect-square w-full overflow-hidden rounded-[20px] border border-white/[0.24] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={handleOpenFullCamera}
                    aria-label="Открыть камеру"
                    className="tap-bounce relative h-full w-full cursor-pointer"
                  >
                    <video
                      ref={tileVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`h-full w-full object-cover transition-opacity duration-300 ${
                        tileCamActive ? 'opacity-100' : 'opacity-0'
                      } ${camFacing === 'user' ? '-scale-x-100' : ''}`}
                    />
                    <div
                      className={`absolute inset-0 flex flex-col items-center justify-center gap-2 ${
                        tileCamActive
                          ? 'bg-black/15'
                          : 'bg-gradient-to-br from-white/[0.14] via-white/[0.05] to-black/20'
                      }`}
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/[0.34] bg-white/[0.2] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.45),0_6px_18px_rgba(0,0,0,0.25)] backdrop-blur-xl">
                        <Camera className="h-5 w-5" />
                      </div>
                      <span className="text-[11.5px] font-semibold text-white/95 drop-shadow">
                        Камера
                      </span>
                    </div>
                  </button>
                  {tileCamActive && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        hapticSelection();
                        setCamFacing((prev) =>
                          prev === 'environment' ? 'user' : 'environment'
                        );
                      }}
                      aria-label="Переключить камеру"
                      className="tap-bounce absolute right-1.5 top-1.5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.2] text-white shadow backdrop-blur-xl cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Native Android MediaStore Gallery Items */}
                {isNative &&
                  galleryItems.map((item) => {
                    const orderIdx = selectedGalleryIds.indexOf(item.id);
                    const isSelected = orderIdx >= 0;
                    const thumbSrc = item.thumbBase64
                      ? `data:image/jpeg;base64,${item.thumbBase64}`
                      : '';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleGallerySelect(item.id)}
                        className="relative aspect-square w-full overflow-hidden rounded-[20px] border border-white/[0.12] bg-white/[0.06] cursor-pointer"
                      >
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={item.name}
                            loading="lazy"
                            className={`h-full w-full object-cover transition-transform duration-150 ${
                              isSelected ? 'scale-[0.9] rounded-[16px]' : ''
                            }`}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/40">
                            {item.kind === 'video' ? (
                              <Video className="h-7 w-7" />
                            ) : (
                              <ImageIcon className="h-7 w-7" />
                            )}
                          </div>
                        )}
                        {isSelected && (
                          <div className="pointer-events-none absolute inset-0 rounded-[20px] ring-2 ring-inset ring-white/90" />
                        )}
                        <span
                          className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold shadow transition-all ${
                            isSelected
                              ? 'border-white bg-white/[0.95] text-[#0b1120] scale-105 shadow-[0_2px_10px_rgba(255,255,255,0.4)]'
                              : 'border-white/75 bg-black/25 text-transparent backdrop-blur-md'
                          }`}
                        >
                          {isSelected ? orderIdx + 1 : ''}
                        </span>
                        {item.kind === 'video' && (
                          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full border border-white/[0.2] bg-black/45 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
                            <Video className="h-3 w-3" />
                            <span>{formatMediaDuration(item.duration) || 'Видео'}</span>
                          </div>
                        )}
                      </button>
                    );
                  })}

                {/* Web preview fallback items picked inside sheet */}
                {!isNative &&
                  webMediaItems.map((item) => {
                    const orderIdx = selectedWebIds.indexOf(item.id);
                    const isSelected = orderIdx >= 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleWebSelect(item.id)}
                        className="relative aspect-square w-full overflow-hidden rounded-[20px] border border-white/[0.14] bg-white/[0.06] cursor-pointer"
                      >
                        {item.kind === 'video' ? (
                          <video
                            src={item.url}
                            muted
                            playsInline
                            className={`h-full w-full object-cover transition-transform duration-150 ${
                              isSelected ? 'scale-[0.9] rounded-[16px]' : ''
                            }`}
                          />
                        ) : (
                          <img
                            src={item.url}
                            alt={item.file.name}
                            className={`h-full w-full object-cover transition-transform duration-150 ${
                              isSelected ? 'scale-[0.9] rounded-[16px]' : ''
                            }`}
                          />
                        )}
                        {isSelected && (
                          <div className="pointer-events-none absolute inset-0 rounded-[20px] ring-2 ring-inset ring-white/90" />
                        )}
                        <span
                          className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold shadow transition-all ${
                            isSelected
                              ? 'border-white bg-white/[0.95] text-[#0b1120] scale-105'
                              : 'border-white/75 bg-black/25 text-transparent backdrop-blur-md'
                          }`}
                        >
                          {isSelected ? orderIdx + 1 : ''}
                        </span>
                        {item.kind === 'video' && (
                          <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full border border-white/[0.2] bg-black/45 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
                            <Video className="h-3 w-3" />
                            <span>Видео</span>
                          </div>
                        )}
                      </button>
                    );
                  })}

                {/* Web add-from-device tile */}
                {!isNative && (
                  <button
                    type="button"
                    onClick={() => webMediaInputRef.current?.click()}
                    className="tap-bounce flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-white/[0.28] bg-white/[0.08] px-2 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] backdrop-blur-xl transition-colors hover:bg-white/[0.15] cursor-pointer"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.16] text-white">
                      <ImageIcon className="h-5 w-5" />
                    </div>
                    <span className="text-[11px] font-medium leading-tight text-white/90">
                      Добавить медиа
                    </span>
                  </button>
                )}
              </div>

              {/* Native permission prompt */}
              {isNative && galleryPermDenied && (
                <div className="mt-4 flex flex-col items-center gap-3 rounded-[26px] border border-white/[0.2] bg-white/[0.09] p-5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-xl">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.26] bg-white/[0.16] text-white">
                    <ImageIcon className="h-6 w-6" />
                  </div>
                  <p className="text-[13.5px] text-white/90">
                    Разрешите доступ к фото и видео, чтобы видеть всю галерею прямо внутри шторки.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void fetchGalleryPage(0, selectedAlbum, true)}
                      className="tap-bounce rounded-full bg-white/[0.92] px-4 py-2 text-[13px] font-semibold text-[#0b1120] shadow-[0_6px_18px_rgba(255,255,255,0.22)] cursor-pointer"
                    >
                      Разрешить доступ
                    </button>
                    <button
                      type="button"
                      onClick={() => openAppPermissionSettings()}
                      className="tap-bounce flex items-center gap-1.5 rounded-full border border-white/[0.24] bg-white/[0.14] px-4 py-2 text-[13px] font-medium text-white backdrop-blur-xl cursor-pointer"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Настройки</span>
                    </button>
                  </div>
                </div>
              )}

              {isNative && galleryLoading && (
                <div className="flex items-center justify-center gap-2 py-6 text-[13px] text-white/75">
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Загрузка галереи…</span>
                </div>
              )}

              {isNative && !galleryLoading && galleryHasMore && !galleryPermDenied && (
                <div className="flex justify-center py-3">
                  <button
                    type="button"
                    onClick={() =>
                      void fetchGalleryPage(galleryItems.length, selectedAlbum, false)
                    }
                    className="tap-bounce rounded-full border border-white/[0.24] bg-white/[0.14] px-5 py-1.5 text-[12.5px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] backdrop-blur-xl hover:bg-white/[0.22] cursor-pointer"
                  >
                    Показать ещё
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB: FILE ===================== */}
          {tab === 'file' && (
            <div className="px-3 pt-1">
              {!dirPath ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void openNativeFolder('internal', 'Внутренняя память')}
                    className="tap-bounce flex w-full items-center gap-3.5 rounded-[24px] border border-white/[0.2] bg-white/[0.1] px-4 py-3.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl transition-all hover:bg-white/[0.16] cursor-pointer"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.18] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]">
                      <HardDrive className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-semibold text-white">
                        Внутренняя память
                      </p>
                      <p className="text-[12px] text-white/60">
                        Все папки и файлы устройства
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void openNativeFolder('downloads', 'Загрузки')}
                    className="tap-bounce flex w-full items-center gap-3.5 rounded-[24px] border border-white/[0.2] bg-white/[0.1] px-4 py-3.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl transition-all hover:bg-white/[0.16] cursor-pointer"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.18] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]">
                      <Download className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-semibold text-white">
                        Загрузки (Downloads)
                      </p>
                      <p className="text-[12px] text-white/60">
                        APK, архивы, PDF, документы и любые файлы
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
                  </button>

                  {extraSdRoots.map((sd) => (
                    <button
                      key={sd.id}
                      type="button"
                      onClick={() => void openNativeFolder(sd.path, sd.label)}
                      className="tap-bounce flex w-full items-center gap-3.5 rounded-[24px] border border-white/[0.2] bg-white/[0.1] px-4 py-3.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl transition-all hover:bg-white/[0.16] cursor-pointer"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.18] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]">
                        <HardDrive className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14.5px] font-semibold text-white">
                          {sd.label}
                        </p>
                        <p className="truncate text-[12px] text-white/60">{sd.path}</p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setSendAsFile(true);
                      setTab('gallery');
                    }}
                    className="tap-bounce flex w-full items-center gap-3.5 rounded-[24px] border border-white/[0.2] bg-white/[0.1] px-4 py-3.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl transition-all hover:bg-white/[0.16] cursor-pointer"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.18] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]">
                      <ImageIcon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-semibold text-white">
                        Галерея без сжатия
                      </p>
                      <p className="text-[12px] text-white/60">
                        Фото и видео в исходном качестве
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/45" />
                  </button>

                  <button
                    type="button"
                    onClick={() => anyFileInputRef.current?.click()}
                    className="tap-bounce flex w-full items-center gap-3.5 rounded-[24px] border border-white/[0.28] bg-white/[0.18] px-4 py-3.5 text-left shadow-[inset_0_1px_1px_rgba(255,255,255,0.42),0_8px_24px_rgba(0,0,0,0.2)] backdrop-blur-xl transition-all hover:bg-white/[0.24] cursor-pointer"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/[0.92] text-[#0b1120] shadow-[0_4px_14px_rgba(255,255,255,0.25)]">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-semibold text-white">
                        Выбрать из проводника
                      </p>
                      <p className="text-[12px] text-white/70">
                        Любой формат: APK, ZIP, PDF, видео, музыка
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/65" />
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {dirLoading ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-white/75">
                      <Loader2 className="h-4 w-4 animate-spin text-white" />
                      <span>Чтение папки…</span>
                    </div>
                  ) : dirError ? (
                    <div className="rounded-[24px] border border-white/[0.2] bg-white/[0.1] p-5 text-center backdrop-blur-xl">
                      <p className="text-[13.5px] text-white/90">{dirError}</p>
                      <button
                        type="button"
                        onClick={() => anyFileInputRef.current?.click()}
                        className="tap-bounce mt-3 rounded-full bg-white/[0.92] px-5 py-2 text-[13px] font-semibold text-[#0b1120] cursor-pointer"
                      >
                        Открыть проводник
                      </button>
                    </div>
                  ) : dirEntries.length === 0 ? (
                    <div className="py-10 text-center text-[13px] text-white/60">
                      Папка пуста
                    </div>
                  ) : (
                    dirEntries.map((entry) => {
                      if (entry.isDir) {
                        return (
                          <button
                            key={entry.path}
                            type="button"
                            onClick={() => void openNativeFolder(entry.path, entry.name)}
                            className="tap-bounce flex w-full items-center gap-3 rounded-[20px] border border-white/[0.12] bg-white/[0.07] px-3 py-2.5 text-left backdrop-blur-xl hover:bg-white/[0.14] cursor-pointer"
                          >
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.15] text-white">
                              <Folder className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[14px] font-medium text-white">
                                {entry.name}
                              </p>
                              <p className="text-[11.5px] text-white/55">Папка</p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-white/40" />
                          </button>
                        );
                      }

                      const isSelected = selectedFileUris.has(entry.uri);
                      const {Icon} = getFileIcon(entry.name, entry.mimeType);
                      return (
                        <button
                          key={entry.uri}
                          type="button"
                          onClick={() => toggleFileEntrySelect(entry)}
                          className={`tap-bounce flex w-full items-center gap-3 rounded-[20px] border px-3 py-2.5 text-left backdrop-blur-xl transition-all cursor-pointer ${
                            isSelected
                              ? 'border-white/[0.42] bg-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                              : 'border-white/[0.1] bg-white/[0.06] hover:bg-white/[0.13]'
                          }`}
                        >
                          <div className="relative flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-2xl border border-white/[0.24] bg-white/[0.14] text-white">
                            <Icon className="h-5 w-5" />
                            <span className="absolute -bottom-0.5 rounded-full border border-white/20 bg-black/70 px-1 text-[7.5px] font-bold tracking-tight text-white">
                              {getFileExtBadge(entry.name)}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-white">
                              {entry.name}
                            </p>
                            <p className="text-[11.5px] text-white/55">
                              {formatFileSize(entry.size) || 'Файл'}
                            </p>
                          </div>
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                              isSelected
                                ? 'border-white bg-white/[0.95] text-[#0b1120]'
                                : 'border-white/40 bg-white/[0.05]'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB: MUSIC ===================== */}
          {tab === 'music' && (
            <div className="px-3 pt-1">
              <div className="mb-3 flex items-center gap-2 rounded-full border border-white/[0.22] bg-white/[0.11] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl">
                <Search className="h-4 w-4 shrink-0 text-white/60" />
                <input
                  type="text"
                  value={audioQuery}
                  onChange={(e) => setAudioQuery(e.target.value)}
                  placeholder="Поиск музыки на устройстве…"
                  className="min-w-0 flex-1 bg-transparent text-[13.5px] text-white placeholder-white/50 outline-none"
                />
                {audioQuery && (
                  <button
                    type="button"
                    onClick={() => setAudioQuery('')}
                    className="text-white/60 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {!isNative ? (
                <div className="flex flex-col items-center gap-3.5 rounded-[26px] border border-white/[0.2] bg-white/[0.1] p-6 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl">
                  <div className="flex h-13 w-13 items-center justify-center rounded-full border border-white/[0.34] bg-white/[0.18] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]">
                    <Music className="h-6 w-6" />
                  </div>
                  <p className="text-[13.5px] text-white/85">
                    Выберите аудиофайлы или треки с устройства для отправки.
                  </p>
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="tap-bounce rounded-full bg-white/[0.92] px-5 py-2.5 text-[13px] font-semibold text-[#0b1120] shadow-[0_8px_22px_rgba(255,255,255,0.24)] cursor-pointer"
                  >
                    Выбрать аудиофайлы
                  </button>
                </div>
              ) : audioPermDenied ? (
                <div className="flex flex-col items-center gap-3 rounded-[26px] border border-white/[0.2] bg-white/[0.1] p-5 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xl">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.3] bg-white/[0.18] text-white">
                    <Music className="h-6 w-6" />
                  </div>
                  <p className="text-[13.5px] text-white/90">
                    Разрешите доступ к аудио, чтобы видеть всю музыку на устройстве.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void fetchAudioPage(0, audioQuery, true)}
                      className="tap-bounce rounded-full bg-white/[0.92] px-4 py-2 text-[13px] font-semibold text-[#0b1120] cursor-pointer"
                    >
                      Разрешить доступ
                    </button>
                    <button
                      type="button"
                      onClick={() => openAppPermissionSettings()}
                      className="tap-bounce rounded-full border border-white/[0.24] bg-white/[0.14] px-4 py-2 text-[13px] font-medium text-white backdrop-blur-xl cursor-pointer"
                    >
                      Настройки
                    </button>
                  </div>
                </div>
              ) : audioLoading && audioItems.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-white/75">
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Поиск треков…</span>
                </div>
              ) : audioItems.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <p className="text-[13.5px] text-white/60">Аудиофайлы не найдены</p>
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="tap-bounce rounded-full border border-white/[0.24] bg-white/[0.14] px-4 py-1.5 text-[12.5px] font-medium text-white backdrop-blur-xl cursor-pointer"
                  >
                    Выбрать через проводник
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {audioItems.map((track) => {
                    const isSelected = selectedAudioIds.includes(track.id);
                    return (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => toggleAudioSelect(track.id)}
                        className={`tap-bounce flex w-full items-center gap-3 rounded-[20px] border px-3 py-2.5 text-left backdrop-blur-xl transition-all cursor-pointer ${
                          isSelected
                            ? 'border-white/[0.42] bg-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                            : 'border-white/[0.1] bg-white/[0.06] hover:bg-white/[0.13]'
                        }`}
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all ${
                            isSelected
                              ? 'border-white bg-white/[0.95] text-[#0b1120] shadow-[0_4px_12px_rgba(255,255,255,0.28)]'
                              : 'border-white/[0.26] bg-white/[0.16] text-white'
                          }`}
                        >
                          {isSelected ? (
                            <Check className="h-5 w-5 stroke-[2.5]" />
                          ) : (
                            <Music className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-white">
                            {track.title || track.name}
                          </p>
                          <p className="truncate text-[11.5px] text-white/60">
                            {[
                              track.artist || 'Неизвестный исполнитель',
                              formatMediaDuration(track.duration),
                              formatFileSize(track.size),
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  {audioHasMore && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          void fetchAudioPage(audioItems.length, audioQuery, false)
                        }
                        className="tap-bounce rounded-full border border-white/[0.24] bg-white/[0.14] px-5 py-1.5 text-[12.5px] font-medium text-white backdrop-blur-xl cursor-pointer"
                      >
                        Показать ещё
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'location' && (
            <div className="flex flex-col gap-3 px-4 pb-[92px]">
              <div className="relative h-[250px] w-full overflow-hidden rounded-3xl border border-white/[0.16] bg-[#0a0d14] shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
                {locCoords ? (
                  <>
                    <iframe
                      title="Ваша геопозиция"
                      src={buildOsmEmbedUrl(locCoords.lat, locCoords.lng, 0.005)}
                      className="h-full w-full border-0"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        fetchCurrentLocation();
                      }}
                      title="Обновить геопозицию"
                      aria-label="Обновить геопозицию"
                      className="tap-bounce absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-[rgba(10,10,14,0.86)] text-white shadow-lg cursor-pointer"
                    >
                      <RefreshCcw className={`h-4 w-4 ${locLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </>
                ) : locLoading ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/75">
                    <Loader2 className="h-6 w-6 animate-spin text-sky-300" />
                    <span className="text-[13px]">Определение вашей геопозиции…</span>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white/75">
                      <MapPin className="h-6 w-6" />
                    </span>
                    <p className="text-[13px] leading-snug text-white/75">
                      {locError || 'Нажмите «Определить», чтобы найти ваше местоположение'}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          void fetchCurrentLocation();
                        }}
                        className="tap-bounce inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/[0.14] px-4 py-2 text-[12.5px] font-medium text-white cursor-pointer"
                      >
                        <RefreshCcw className="h-3.5 w-3.5" />
                        <span>{locPermDenied ? 'Запросить доступ' : 'Повторить'}</span>
                      </button>
                      {locPermDenied && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!openAppPermissionSettings()) {
                              onNotify('Разрешите геолокацию в настройках браузера (значок замка)');
                            }
                          }}
                          className="tap-bounce inline-flex items-center gap-1.5 rounded-full bg-white/[0.92] px-4 py-2 text-[12.5px] font-semibold text-[#0b1120] cursor-pointer"
                        >
                          <Settings className="h-3.5 w-3.5" />
                          <span>Настройки</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {locCoords && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.14] bg-white/[0.07] px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.1] text-sky-300">
                      <Navigation className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-white">
                        Моя текущая геопозиция
                      </div>
                      <div className="truncate font-mono-num text-[11px] text-white/60">
                        {locCoords.lat.toFixed(5)}, {locCoords.lng.toFixed(5)}
                        {typeof locCoords.accuracy === 'number'
                          ? ` · ±${Math.round(locCoords.accuracy)} м`
                          : ''}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!locCoords || locSending || !onSendLocation}
                onClick={() => void handleConfirmSendLocation()}
                className="tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/[0.94] px-4 text-[14px] font-semibold text-[#0b1120] shadow-[0_8px_24px_rgba(255,255,255,0.22)] disabled:opacity-45 cursor-pointer"
              >
                {locSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>Отправить свою геопозицию</span>
              </button>

              {onSendLiveLocation && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-white/65">
                    <Navigation className="h-3.5 w-3.5 text-[#7DD3FC]" />
                    <span>Трансляция геопозиции (Live)</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      {sec: 900, label: '15 мин'},
                      {sec: 3600, label: '1 час'},
                      {sec: 28800, label: '8 часов'},
                    ].map((opt) => (
                      <button
                        key={opt.sec}
                        type="button"
                        disabled={!locCoords || locSending}
                        onClick={async () => {
                          if (!locCoords || locSending) return;
                          setLocSending(true);
                          try {
                            await onSendLiveLocation(locCoords.lat, locCoords.lng, opt.sec);
                            onClose();
                          } catch (err) {
                            onNotify(
                              err instanceof Error
                                ? err.message
                                : 'Не удалось запустить трансляцию геопозиции'
                            );
                          } finally {
                            setLocSending(false);
                          }
                        }}
                        className="tap-bounce flex h-10 items-center justify-center rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/12 text-[12px] font-semibold text-[#7DD3FC] hover:bg-[#38BDF8]/22 disabled:opacity-45 cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ===================== TAB: POLL ===================== */}
          {tab === 'poll' && (
            pollUnsupportedReason ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
                <span className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border border-white/[0.24] bg-white/[0.12] text-white/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.35)] backdrop-blur-xl">
                  <BarChart3 className="h-6 w-6" />
                </span>
                <p className="max-w-xs text-[14.5px] font-semibold text-white">
                  Недоступно в этом чате
                </p>
                <p className="mt-1.5 max-w-xs text-[13px] leading-relaxed text-white/70">
                  {pollUnsupportedReason}
                </p>
              </div>
            ) : (
            <div className="space-y-3 px-3.5 pb-4 pt-1">
              {/* Question card */}
              <div className="rounded-[22px] border border-white/[0.2] bg-white/[0.08] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl">
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-white/60">
                  Вопрос
                </label>
                <textarea
                  rows={2}
                  maxLength={255}
                  value={pollQuestion}
                  onChange={(e) => {
                    setPollError(null);
                    setPollQuestion(e.target.value);
                  }}
                  placeholder={pollQuiz ? 'Задайте вопрос викторины…' : 'О чём хотите спросить?'}
                  className="w-full resize-none rounded-2xl border border-white/[0.18] bg-white/[0.08] px-3.5 py-2.5 text-[14px] text-white placeholder-white/45 outline-none focus:border-white/40 focus:bg-white/[0.12] transition-colors"
                />
              </div>

              {/* Options card */}
              <div className="rounded-[22px] border border-white/[0.2] bg-white/[0.08] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                    Варианты ответа ({pollOptions.length}/10)
                  </span>
                  {pollQuiz && (
                    <span className="rounded-full border border-white/25 bg-white/[0.14] px-2.5 py-0.5 text-[10.5px] font-medium text-white/90">
                      Отметьте верный
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  {pollOptions.map((opt, idx) => {
                    const isCorrect = pollQuiz && pollCorrectIndex === idx;
                    return (
                      <div key={idx} className="flex items-center gap-2">
                        {pollQuiz && (
                          <button
                            type="button"
                            onClick={() => {
                              hapticSelection();
                              setPollCorrectIndex(idx);
                            }}
                            title="Отметить как правильный ответ"
                            aria-label={`Отметить вариант ${idx + 1} как правильный`}
                            className={`tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition-all cursor-pointer ${
                              isCorrect
                                ? 'border-white/90 bg-white/[0.92] text-[#0b1120] shadow-[0_4px_16px_rgba(255,255,255,0.28)]'
                                : 'border-white/[0.2] bg-white/[0.08] text-white/40 hover:bg-white/[0.15] hover:text-white/80'
                            }`}
                          >
                            <Check className="h-4 w-4 stroke-[2.5]" />
                          </button>
                        )}

                        <input
                          type="text"
                          maxLength={100}
                          value={opt}
                          onChange={(e) => {
                            setPollError(null);
                            const val = e.target.value;
                            setPollOptions((prev) =>
                              prev.map((item, i) => (i === idx ? val : item))
                            );
                          }}
                          placeholder={`Вариант ${idx + 1}`}
                          className={`h-10 min-w-0 flex-1 rounded-2xl border px-3.5 text-[13.5px] text-white placeholder-white/45 outline-none transition-colors ${
                            isCorrect
                              ? 'border-white/60 bg-white/[0.16]'
                              : 'border-white/[0.18] bg-white/[0.08] focus:border-white/40 focus:bg-white/[0.12]'
                          }`}
                        />

                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePollOption(idx)}
                            aria-label="Удалить вариант"
                            className="tap-bounce flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/[0.16] bg-white/[0.06] text-white/55 hover:bg-red-500/20 hover:text-red-200 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {pollOptions.length < 10 && (
                  <button
                    type="button"
                    onClick={handleAddPollOption}
                    className="tap-bounce mt-2.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/[0.28] bg-white/[0.06] text-[13px] font-medium text-white/85 hover:border-white/45 hover:bg-white/[0.12] transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Добавить вариант</span>
                  </button>
                )}
              </div>

              {/* Settings card */}
              <div className="space-y-0.5 rounded-[22px] border border-white/[0.2] bg-white/[0.08] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl">
                {!isChannel && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setPollAnonymous((v) => !v);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] cursor-pointer"
                  >
                    <div>
                      <div className="text-[13px] font-medium text-white">
                        Анонимное голосование
                      </div>
                      <div className="text-[11px] text-white/55">
                        Никто не увидит, кто как проголосовал
                      </div>
                    </div>
                    <ToggleSwitch checked={pollAnonymous} label="Анонимное голосование" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={pollQuiz}
                  onClick={() => {
                    if (!pollQuiz) {
                      hapticSelection();
                      setPollMultipleChoice((v) => !v);
                    }
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                >
                  <div>
                    <div className="text-[13px] font-medium text-white">
                      Выбор нескольких ответов
                    </div>
                    <div className="text-[11px] text-white/55">
                      Можно отметить сразу несколько вариантов
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={!pollQuiz && pollMultipleChoice}
                    label="Выбор нескольких ответов"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => handleTogglePollQuiz(!pollQuiz)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] cursor-pointer"
                >
                  <div>
                    <div className="text-[13px] font-medium text-white">
                      Режим викторины
                    </div>
                    <div className="text-[11px] text-white/55">
                      Один правильный ответ без возможности изменить
                    </div>
                  </div>
                  <ToggleSwitch checked={pollQuiz} label="Режим викторины" />
                </button>
              </div>

              {pollQuiz && (
                <div className="rounded-[22px] border border-white/[0.2] bg-white/[0.08] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl">
                  <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-white/60">
                    Пояснение (необязательно)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={200}
                    value={pollSolution}
                    onChange={(e) => setPollSolution(e.target.value)}
                    placeholder="Появится, если пользователь выберет ответ…"
                    className="w-full resize-none rounded-2xl border border-white/[0.18] bg-white/[0.08] px-3.5 py-2 text-[13px] text-white placeholder-white/45 outline-none focus:border-white/40 focus:bg-white/[0.12] transition-colors"
                  />
                </div>
              )}

              {pollError && (
                <div className="rounded-2xl border border-red-300/35 bg-red-500/20 px-3.5 py-2.5 text-[12.5px] text-red-100 backdrop-blur-xl">
                  {pollError}
                </div>
              )}

              <button
                type="button"
                disabled={!canSubmitPoll}
                onClick={() => void handleConfirmSendPoll()}
                className="tap-bounce flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-white/30 bg-white/[0.94] px-4 text-[14px] font-semibold text-[#0b1120] shadow-[0_8px_24px_rgba(255,255,255,0.22)] disabled:opacity-45 cursor-pointer"
              >
                {pollSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{pollQuiz ? 'Создать викторину' : 'Создать опрос'}</span>
              </button>
            </div>
            )
          )}
        </div>

        {/* Floating Selection Send Bar */}
        {totalSelectedCount > 0 && tab !== 'location' && tab !== 'poll' && (
          <div className="pointer-events-none absolute inset-x-3 bottom-[84px] z-20 flex flex-col gap-2">
            {showCaptionEmoji && (
              <div className="pointer-events-auto">
                <StandardEmojiPicker
                  compact
                  onSelectEmoji={(emoji) => {
                    const el = captionInputRef.current;
                    setCaption((prev) => {
                      const start =
                        el && typeof el.selectionStart === 'number'
                          ? el.selectionStart
                          : prev.length;
                      const end =
                        el && typeof el.selectionEnd === 'number'
                          ? el.selectionEnd
                          : start;
                      const next = prev.slice(0, start) + emoji + prev.slice(end);
                      const caret = start + emoji.length;
                      window.requestAnimationFrame(() => {
                        const target = captionInputRef.current;
                        if (!target) return;
                        target.focus();
                        try {
                          target.setSelectionRange(caret, caret);
                        } catch {
                          // ignore
                        }
                      });
                      return next;
                    });
                  }}
                  onClose={() => setShowCaptionEmoji(false)}
                />
              </div>
            )}
            <div className="pointer-events-auto flex w-full items-center gap-2 rounded-full border border-white/[0.28] bg-[#0a0f1c]/55 p-1.5 pl-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.34),0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setShowCaptionEmoji((v) => !v);
                }}
                title="Эмодзи"
                aria-label="Добавить эмодзи в подпись"
                className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  showCaptionEmoji
                    ? 'bg-sky-400/25 text-sky-300'
                    : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Smile className="h-[18px] w-[18px]" />
              </button>
              <input
                ref={captionInputRef}
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Добавить подпись…"
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-white placeholder-white/55 outline-none"
              />
              {canEditSingleGalleryPhoto && (
                <button
                  type="button"
                  disabled={sendingSelection}
                  onClick={() => void handleOpenGalleryEditor()}
                  title="Редактировать фото"
                  aria-label="Редактировать фото"
                  className="tap-bounce flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.22] bg-white/[0.14] text-white hover:bg-white/[0.24] disabled:opacity-50 cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                disabled={sendingSelection}
                onClick={() => void handleConfirmSend()}
                className="tap-bounce flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.94] px-4 py-2 text-[13.5px] font-semibold text-[#0b1120] shadow-[0_6px_20px_rgba(255,255,255,0.3),inset_0_1px_0_rgba(255,255,255,1)] disabled:opacity-60 cursor-pointer"
              >
                {sendingSelection ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{totalSelectedCount}</span>
              </button>
            </div>
          </div>
        )}

        {/* Floating iPhone-Style White Liquid Glass Bottom Dock */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
          <div
            className={`pointer-events-auto grid w-full ${
              onSendPoll ? 'max-w-[430px] grid-cols-5' : 'max-w-[390px] grid-cols-4'
            } gap-1 rounded-full border border-white/[0.3] bg-white/[0.14] p-1.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.48),inset_0_-1px_1px_rgba(255,255,255,0.12),0_14px_38px_rgba(0,0,0,0.42)] backdrop-blur-2xl`}
          >
            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setTab('gallery');
                setAlbumMenuOpen(false);
              }}
              className={`tap-bounce flex flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-all duration-200 cursor-pointer ${
                tab === 'gallery'
                  ? 'bg-white/[0.92] text-[#090d16] shadow-[0_6px_20px_rgba(255,255,255,0.32),inset_0_1px_0_rgba(255,255,255,1)]'
                  : 'bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-white/[0.18]'
              }`}
            >
              <ImageIcon className="h-[18px] w-[18px]" />
              <span className="text-[10px] font-semibold leading-none">
                Галерея
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setTab('file');
                setAlbumMenuOpen(false);
              }}
              className={`tap-bounce flex flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-all duration-200 cursor-pointer ${
                tab === 'file'
                  ? 'bg-white/[0.92] text-[#090d16] shadow-[0_6px_20px_rgba(255,255,255,0.32),inset_0_1px_0_rgba(255,255,255,1)]'
                  : 'bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-white/[0.18]'
              }`}
            >
              <FileIcon className="h-[18px] w-[18px]" />
              <span className="text-[10px] font-semibold leading-none">
                Файл
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setTab('music');
                setAlbumMenuOpen(false);
              }}
              className={`tap-bounce flex flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-all duration-200 cursor-pointer ${
                tab === 'music'
                  ? 'bg-white/[0.92] text-[#090d16] shadow-[0_6px_20px_rgba(255,255,255,0.32),inset_0_1px_0_rgba(255,255,255,1)]'
                  : 'bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-white/[0.18]'
              }`}
            >
              <Music className="h-[18px] w-[18px]" />
              <span className="text-[10px] font-semibold leading-none">
                Музыка
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                hapticSelection();
                setTab('location');
                setAlbumMenuOpen(false);
              }}
              className={`tap-bounce flex flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-all duration-200 cursor-pointer ${
                tab === 'location'
                  ? 'bg-white/[0.92] text-[#090d16] shadow-[0_6px_20px_rgba(255,255,255,0.32),inset_0_1px_0_rgba(255,255,255,1)]'
                  : 'bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-white/[0.18]'
              }`}
            >
              <MapPin className="h-[18px] w-[18px]" />
              <span className="text-[10px] font-semibold leading-none">
                Гео
              </span>
            </button>

            {onSendPoll && (
              <button
                type="button"
                onClick={() => {
                  hapticSelection();
                  setTab('poll');
                  setAlbumMenuOpen(false);
                }}
                className={`tap-bounce flex flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-all duration-200 cursor-pointer ${
                  tab === 'poll'
                    ? 'bg-white/[0.92] text-[#090d16] shadow-[0_6px_20px_rgba(255,255,255,0.32),inset_0_1px_0_rgba(255,255,255,1)]'
                    : 'bg-white/[0.08] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-white/[0.18]'
                }`}
              >
                <BarChart3 className="h-[18px] w-[18px]" />
                <span className="text-[10px] font-semibold leading-none">
                  Опрос
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* FULL-SCREEN IN-APP CAMERA OVERLAY */}
      {cameraOpen && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black safe-pt safe-pb">
          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between px-4 py-3">
            <button
              type="button"
              onClick={() => {
                if (capturedMedia) {
                  clearCapturedMedia();
                } else {
                  stopFullCamera();
                  setCameraOpen(false);
                }
              }}
              aria-label="Закрыть камеру"
              className="tap-bounce flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            {camRecording ? (
              <div className="flex items-center gap-2 rounded-full bg-red-600/90 px-3.5 py-1 text-[13px] font-semibold text-white">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                <span>{formatMediaDuration(camRecordSec)}</span>
              </div>
            ) : capturedMedia ? (
              <span className="rounded-full bg-black/50 px-3 py-1 text-[13px] font-medium text-white">
                {capturedMedia.kind === 'video' ? 'Видео' : 'Фото'}
              </span>
            ) : null}

            <div className="h-10 w-10" />
          </div>

          {/* Live Viewfinder OR Capture Preview */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
            {capturedMedia ? (
              capturedMedia.kind === 'video' ? (
                <video
                  src={capturedMedia.url}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <img
                  src={capturedMedia.url}
                  alt="Снимок"
                  className="max-h-full max-w-full object-contain"
                />
              )
            ) : camError ? (
              <div className="flex max-w-xs flex-col items-center gap-3 px-6 text-center">
                <Camera className="h-10 w-10 text-white/50" />
                <p className="text-[14px] text-white/85">{camError}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void startFullCameraStream(camFacing, camMode === 'video')}
                    className="rounded-full bg-[#38BDF8] px-4 py-2 text-[13px] font-semibold text-[#050507] cursor-pointer"
                  >
                    Повторить
                  </button>
                  <button
                    type="button"
                    onClick={() => openAppPermissionSettings()}
                    className="rounded-full bg-white/15 px-4 py-2 text-[13px] font-medium text-white cursor-pointer"
                  >
                    Настройки
                  </button>
                </div>
              </div>
            ) : (
              <video
                ref={fullVideoRef}
                autoPlay
                playsInline
                muted
                className={`h-full w-full object-cover transition-opacity duration-200 ${
                  camFacing === 'user' ? '-scale-x-100' : ''
                } ${camSwitching ? 'opacity-60' : 'opacity-100'}`}
              />
            )}
          </div>

          {/* Camera Controls */}
          {capturedMedia ? (
            <div className="relative bg-black/90 px-4 py-4">
              {showCaptureEmoji && (
                <div className="absolute inset-x-3 bottom-full z-30 mb-2">
                  <StandardEmojiPicker
                    compact
                    onSelectEmoji={(emoji) => {
                      const el = captureCaptionRef.current;
                      setCaptureCaption((prev) => {
                        const start =
                          el && typeof el.selectionStart === 'number'
                            ? el.selectionStart
                            : prev.length;
                        const end =
                          el && typeof el.selectionEnd === 'number'
                            ? el.selectionEnd
                            : start;
                        const next = prev.slice(0, start) + emoji + prev.slice(end);
                        const caret = start + emoji.length;
                        window.requestAnimationFrame(() => {
                          const target = captureCaptionRef.current;
                          if (!target) return;
                          target.focus();
                          try {
                            target.setSelectionRange(caret, caret);
                          } catch {
                            // ignore
                          }
                        });
                        return next;
                      });
                    }}
                    onClose={() => setShowCaptureEmoji(false)}
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={clearCapturedMedia}
                  className="tap-bounce flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white cursor-pointer"
                  aria-label="Переснять"
                >
                  <RefreshCcw className="h-5 w-5" />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      hapticSelection();
                      setShowCaptureEmoji((v) => !v);
                    }}
                    title="Эмодзи"
                    aria-label="Добавить эмодзи в подпись"
                    className={`tap-bounce flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
                      showCaptureEmoji
                        ? 'bg-sky-400/25 text-sky-300'
                        : 'text-white/70 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Smile className="h-[18px] w-[18px]" />
                  </button>
                  <input
                    ref={captureCaptionRef}
                    type="text"
                    value={captureCaption}
                    onChange={(e) => setCaptureCaption(e.target.value)}
                    placeholder="Подпись…"
                    className="min-w-0 flex-1 bg-transparent pr-2 text-[14px] text-white placeholder-white/45 outline-none"
                  />
                </div>
              {capturedMedia.kind === 'photo' && (
                <button
                  type="button"
                  onClick={() => {
                    hapticSelection();
                    setEditingPhoto({source: 'camera', file: capturedMedia.file});
                  }}
                  aria-label="Редактировать фото"
                  title="Редактировать фото"
                  className="tap-bounce flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSendCaptured}
                aria-label="Отправить"
                className="glass-btn-accent tap-bounce flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white cursor-pointer"
              >
                <Send className="h-5 w-5" />
              </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 bg-black/85 pb-5 pt-3">
              {/* Mode selector */}
              <div className="flex items-center gap-1 rounded-full bg-white/10 p-1">
                <button
                  type="button"
                  disabled={camRecording}
                  onClick={() => {
                    hapticSelection();
                    setCamMode('photo');
                  }}
                  className={`rounded-full px-4 py-1 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    camMode === 'photo'
                      ? 'bg-white text-black'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  Фото
                </button>
                <button
                  type="button"
                  disabled={camRecording}
                  onClick={() => {
                    hapticSelection();
                    setCamMode('video');
                  }}
                  className={`rounded-full px-4 py-1 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                    camMode === 'video'
                      ? 'bg-white text-black'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  Видео
                </button>
              </div>

              {/* Shutter row */}
              <div className="flex w-full max-w-xs items-center justify-between px-6">
                <div className="h-12 w-12" />

                <button
                  type="button"
                  disabled={!camReady}
                  onClick={
                    camMode === 'photo' ? handleTakePhoto : handleToggleVideoRecord
                  }
                  aria-label={
                    camMode === 'photo'
                      ? 'Сделать фото'
                      : camRecording
                        ? 'Остановить запись'
                        : 'Начать запись'
                  }
                  className="tap-bounce flex h-[72px] w-[72px] items-center justify-center rounded-full border-4 border-white/90 p-1.5 disabled:opacity-40 cursor-pointer"
                >
                  {camMode === 'photo' ? (
                    <span className="h-full w-full rounded-full bg-white" />
                  ) : camRecording ? (
                    <span className="h-7 w-7 rounded-md bg-red-500" />
                  ) : (
                    <span className="h-full w-full rounded-full bg-red-500" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={camRecording}
                  onClick={() => void handleSwitchCamera()}
                  aria-label="Переключить камеру"
                  title="Переключить камеру"
                  className="tap-bounce flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md disabled:opacity-40 cursor-pointer"
                >
                  <RotateCw
                    className={`h-5 w-5 transition-transform duration-300 ${
                      camFacing === 'user' ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {editingPhoto && (
        <PhotoEditorModal
          file={editingPhoto.file}
          confirmLabel={editingPhoto.source === 'gallery' ? 'Отправить' : 'Готово'}
          confirmIcon={editingPhoto.source === 'gallery' ? 'send' : 'check'}
          onCancel={() => setEditingPhoto(null)}
          onSave={(editedFile) => {
            const origin = editingPhoto.source;
            setEditingPhoto(null);
            if (origin === 'camera') {
              const nextUrl = URL.createObjectURL(editedFile);
              setCapturedMedia((prev) => {
                if (prev?.url?.startsWith('blob:')) URL.revokeObjectURL(prev.url);
                return {file: editedFile, url: nextUrl, kind: 'photo'};
              });
            } else {
              const cap = caption.trim();
              onClose();
              onSendItems(
                [{file: editedFile, kind: sendAsFile ? 'file' : 'photo', forceDocument: sendAsFile}],
                cap
              );
            }
          }}
        />
      )}
    </div>
  );

  return ReactDOM.createPortal(content, document.body);
};

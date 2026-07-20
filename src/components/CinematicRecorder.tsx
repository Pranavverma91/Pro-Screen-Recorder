import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Search, Menu, X, Play, ChevronLeft, ChevronRight,
  Monitor, Clock, Calendar, Video, Download, Square, Settings2, Trash2, Mic, MicOff, Film, MonitorPlay, CloudOff, Pencil, Sparkles, Scissors, Pause
} from 'lucide-react';
import { saveVideoToDB, getVideosFromDB, deleteVideoFromDB, updateVideoInDB, VideoWithUrl } from '../lib/storage';

export default function CinematicRecorder() {
  // --- Recording State ---
  const isMobile = typeof window !== 'undefined' && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const canRecordScreen = typeof navigator !== 'undefined' && navigator.mediaDevices && !!navigator.mediaDevices.getDisplayMedia && !isMobile;
  
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [videoSource, setVideoSource] = useState<'screen' | 'camera'>(canRecordScreen ? 'screen' : 'camera');
  const [fps, setFps] = useState<number>(60);
  const [hdrMode, setHdrMode] = useState(false);
  const [format, setFormat] = useState<string>('video/webm');
  
  const [savedVideos, setSavedVideos] = useState<VideoWithUrl[]>([]);
  const [previewTitle, setPreviewTitle] = useState("");
  const [editingVideo, setEditingVideo] = useState<VideoWithUrl | null>(null);
  const [editTitle, setEditTitle] = useState("");

  // --- Trim State ---
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(100);
  const [isTrimming, setIsTrimming] = useState(false);
  const [trimProgress, setTrimProgress] = useState(0);
  const trimVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (editingVideo) {
      setTrimStart(0);
      setTrimEnd(100);
      setTrimProgress(0);
    }
  }, [editingVideo]);
  
  // --- UI State ---
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [showFeatures, setShowFeatures] = useState(false);

  // --- Refs ---
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Check supported formats
  const supportedFormats = useMemo(() => {
    const formats = [
      { label: 'WebM (VP9)', value: 'video/webm; codecs=vp9' },
      { label: 'WebM', value: 'video/webm' },
      { label: 'MP4', value: 'video/mp4' },
    ];
    if (typeof MediaRecorder === 'undefined') return [];
    if (typeof MediaRecorder.isTypeSupported !== 'function') {
      return [{ label: 'MP4', value: 'video/mp4' }];
    }
    return formats.filter(f => MediaRecorder.isTypeSupported(f.value));
  }, []);

  useEffect(() => {
    const loadVideos = async () => {
      const videos = await getVideosFromDB();
      setSavedVideos(videos);
    };
    loadVideos();
  }, []);

  useEffect(() => {
    if (supportedFormats.length > 0 && !supportedFormats.find(f => f.value === format)) {
      setFormat(supportedFormats[0].value);
    }
  }, [supportedFormats, format]);

  // Timer logic
  useEffect(() => {
    if (isRecording && !isPaused) {
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording, isPaused]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const startRecording = async () => {
    try {
      setVideoUrl(null);
      setRecordingTime(0);

      const audioConfig = includeAudio ? {
          echoCancellation: true,
          noiseSuppression: true,
          sampleRate: 44100
      } : false;

      let stream: MediaStream;
      
      if (videoSource === 'camera') {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { frameRate: { ideal: fps } },
          audio: audioConfig
        });
      } else {
        if (!navigator.mediaDevices.getDisplayMedia) {
          alert('Screen recording is not supported on this device/browser. Try using the Camera source instead.');
          return;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { 
            frameRate: { ideal: fps },
            displaySurface: "monitor",
            ...(hdrMode ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : {})
          },
          audio: audioConfig
        });
      }
      
      streamRef.current = stream;

      let mimeType = format;
      if (typeof MediaRecorder.isTypeSupported === 'function' && !MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = supportedFormats[0]?.value || 'video/mp4';
      } else if (typeof MediaRecorder.isTypeSupported !== 'function') {
        mimeType = 'video/mp4';
      }

      const options: MediaRecorderOptions = { mimeType };
      if (hdrMode) {
        options.videoBitsPerSecond = 8000000; // 8 Mbps for high quality
      }

      const mediaRecorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setVideoUrl(url);
        setPreviewTitle(`Recording_${new Date().toISOString().replace(/[:.]/g, '-')}`);
      };

      stream.getVideoTracks()[0].onended = () => stopRecording();

      mediaRecorder.start();
      setIsRecording(true);
      setIsPaused(false);
      setShowSettings(false);
      setShowGallery(false);
    } catch (err) {
      console.error("Error starting recording:", err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      // Need to resume first before stopping in some browsers, or just stop
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
    }
    setIsRecording(false);
    setIsPaused(false);
  };

  const togglePause = () => {
    if (mediaRecorderRef.current && isRecording) {
      if (isPaused) {
        mediaRecorderRef.current.resume();
        setIsPaused(false);
      } else {
        mediaRecorderRef.current.pause();
        setIsPaused(true);
      }
    }
  };

  const handleDownload = async () => {
    if (!videoUrl) return;
    
    const ext = format.includes('mp4') ? 'mp4' : 'webm';
    const filename = `${previewTitle.trim() || 'Untitled_Recording'}.${ext}`;

    const a = document.createElement('a');
    a.href = videoUrl;
    a.download = filename;
    a.click();

    if (chunksRef.current.length > 0) {
      const mimeType = format;
      const blob = new Blob(chunksRef.current, { type: mimeType });
      const newVideo = await saveVideoToDB({
        blob,
        name: filename,
        createdAt: Date.now(),
        duration: recordingTime,
        format: mimeType
      });
      setSavedVideos(prev => [newVideo, ...prev]);
    }
    
    setVideoUrl(null);
    setRecordingTime(0);
    setPreviewTitle("");
    chunksRef.current = [];
  };

  const handleDeleteSaved = async (id: string) => {
    await deleteVideoFromDB(id);
    setSavedVideos(prev => prev.filter(v => v.id !== id));
  };

  const handleTrimAndSave = async () => {
    if (!trimVideoRef.current || !editingVideo) return;
    setIsTrimming(true);

    const videoNode = trimVideoRef.current;
    
    // Convert percentages to seconds
    const durationSec = videoNode.duration;
    if (!durationSec || isNaN(durationSec)) {
      setIsTrimming(false);
      return;
    }

    const startSec = (trimStart / 100) * durationSec;
    const endSec = (trimEnd / 100) * durationSec;

    videoNode.currentTime = startSec;
    
    // We capture stream
    let stream: MediaStream;
    try {
      stream = (videoNode as any).captureStream ? (videoNode as any).captureStream() : (videoNode as any).mozCaptureStream();
    } catch (e) {
      console.error("captureStream not supported", e);
      setIsTrimming(false);
      return;
    }

    const mediaRecorder = new MediaRecorder(stream, { mimeType: format });
    const chunks: BlobPart[] = [];
    
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    
    mediaRecorder.onstop = async () => {
      const trimmedBlob = new Blob(chunks, { type: format });
      const ext = editingVideo.name.substring(editingVideo.name.lastIndexOf('.'));
      const newName = `${editTitle.trim() || 'Trimmed_Video'}${ext}`;
      
      const newVideo = await saveVideoToDB({
        blob: trimmedBlob,
        name: newName,
        createdAt: Date.now(),
        duration: endSec - startSec,
        format: format
      });
      
      setSavedVideos(prev => [newVideo, ...prev]);
      setIsTrimming(false);
      setEditingVideo(null);
    };
    
    mediaRecorder.start(100);
    videoNode.play();
    
    const checkTime = () => {
      if (!trimVideoRef.current) {
        mediaRecorder.stop();
        return;
      }
      const currentNode = trimVideoRef.current;
      if (currentNode.currentTime >= endSec) {
        mediaRecorder.stop();
        currentNode.pause();
      } else {
        const currentProgress = ((currentNode.currentTime - startSec) / (endSec - startSec)) * 100;
        setTrimProgress(currentProgress);
        requestAnimationFrame(checkTime);
      }
    };
    requestAnimationFrame(checkTime);
  };

  return (
    <div className="relative w-full h-screen overflow-hidden bg-black text-white font-sans">
      
      {/* BACKGROUND VIDEO */}
      <video
        className="absolute inset-0 w-full h-full object-cover z-0"
        src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260406_094145_4a271a6c-3869-4f1c-8aa7-aeb0cb227994.mp4"
        autoPlay
        loop
        muted
        playsInline
      />

      {/* BOTTOM BLUR OVERLAY */}
      <div className="absolute inset-0 z-[1] backdrop-blur-xl mask-bottom-blur pointer-events-none" />

      {/* MAIN CONTENT WRAPPER */}
      <div className="absolute inset-0 z-10 flex flex-col pointer-events-none">
        
        {/* NAVBAR */}
        <nav className="relative z-50 flex items-center px-4 sm:px-6 md:px-12 py-4 md:py-6 pointer-events-auto">
          {/* Logo */}
          <div className="flex-1 flex items-center text-xl sm:text-2xl font-bold tracking-widest animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            PRO SCREEN RECORDER
          </div>

          {/* Desktop Links */}
          <div className="hidden lg:flex flex-1 justify-center items-center gap-8">
            {['Features', 'Gallery'].map((item, idx) => (
              <button 
                key={item} 
                onClick={() => {
                  if (item === 'Gallery') setShowGallery(true);
                  if (item === 'Features') setShowFeatures(true);
                }}
                className="text-sm font-medium hover:text-gray-300 transition-colors animate-blur-fade-up" 
                style={{ animationDelay: `${100 + idx * 50}ms` }}
              >
                {item}
              </button>
            ))}
          </div>

          {/* Right Actions */}
          <div className="flex flex-1 justify-end items-center gap-3">
            
            <button 
              className="lg:hidden flex items-center justify-center w-10 h-10 rounded-full liquid-glass animate-blur-fade-up" 
              style={{ animationDelay: '350ms' }}
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            >
              <div className="relative w-full h-full flex items-center justify-center">
                 <Menu className={`absolute transition-all duration-500 ease-out ${isMobileMenuOpen ? 'rotate-180 opacity-0 scale-50' : 'rotate-0 opacity-100 scale-100'}`} size={18} />
                 <X className={`absolute transition-all duration-500 ease-out ${!isMobileMenuOpen ? '-rotate-180 opacity-0 scale-50' : 'rotate-0 opacity-100 scale-100'}`} size={18} />
              </div>
            </button>
          </div>
        </nav>

        {/* MOBILE MENU */}
        <div className={`absolute top-[72px] left-4 right-4 z-40 bg-gray-900/95 backdrop-blur-lg border border-gray-800 rounded-2xl shadow-2xl transition-all duration-500 ease-out pointer-events-auto ${isMobileMenuOpen ? 'translate-y-0 opacity-100' : '-translate-y-4 opacity-0 pointer-events-none'}`}>
          <div className="p-4 flex flex-col gap-2">
            {['Features', 'Gallery'].map((item, idx) => (
              <button 
                key={item} 
                onClick={() => {
                  if (item === 'Gallery') {
                    setShowGallery(true);
                    setIsMobileMenuOpen(false);
                  }
                  if (item === 'Features') {
                    setShowFeatures(true);
                    setIsMobileMenuOpen(false);
                  }
                }}
                className="text-left py-3 px-4 rounded-lg hover:bg-gray-800/50 text-sm font-medium transition-colors" 
                style={{ transitionDelay: `${isMobileMenuOpen ? idx * 50 : 0}ms` }}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {/* HERO CONTENT */}
        <div className="flex-1 flex flex-col justify-end px-4 sm:px-6 md:px-12 pb-8 md:pb-16 pointer-events-auto">
           <div className="flex flex-col md:flex-row md:items-end gap-8">
              
              <div className="flex-1">
                 {/* Metadata */}
                 <div className="flex flex-wrap gap-3 sm:gap-6 mb-6 md:mb-8 text-xs sm:text-sm animate-blur-fade-up" style={{ animationDelay: '300ms' }}>
                    <div className="flex items-center gap-2 font-medium">
                      <Monitor className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />
                      4K Ultra HD
                    </div>
                    <div className="flex items-center gap-2 text-gray-300">
                      <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
                      Unlimited
                    </div>
                    <div className="flex items-center gap-2 text-gray-300">
                      <Calendar className="w-4 h-4 sm:w-5 sm:h-5" />
                      Browser Native
                    </div>
                 </div>

                 {/* Title */}
                 {isRecording ? (
                   <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-normal tracking-[-0.04em] mb-4 md:mb-6 animate-blur-fade-up text-red-500 flex items-center gap-4" style={{ animationDelay: '0ms' }}>
                     <div className="w-4 h-4 md:w-6 md:h-6 bg-red-500 rounded-full animate-pulse shrink-0" />
                     {formatTime(recordingTime)}
                   </h1>
                 ) : (
                   <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-normal tracking-[-0.04em] mb-4 md:mb-6 animate-blur-fade-up" style={{ animationDelay: '400ms' }}>
                     One Click. Endless Recording
                   </h1>
                 )}

                 {/* Description */}
                 <p className="text-base sm:text-lg md:text-xl text-gray-400 mb-6 md:mb-12 max-w-2xl animate-blur-fade-up" style={{ animationDelay: '500ms' }}>
                   It is a web-based screen recording application that allows users to record their entire screen, a specific application window, or a browser tab with high-quality video and optional microphone audio. It provides an intuitive interface with features such as start, pause, resume, and stop recording, along with instant preview and download functionality.
                 </p>

                 {/* CTA Buttons */}
                 <div className="flex flex-wrap gap-3 sm:gap-4">
                    <button 
                      onClick={isRecording ? stopRecording : startRecording}
                      className="bg-white text-black rounded-full font-medium px-6 sm:px-8 py-2.5 sm:py-3 flex items-center gap-2 hover:bg-gray-200 transition-colors animate-blur-fade-up" 
                      style={{ animationDelay: '600ms' }}
                    >
                      {isRecording ? <Square size={18} className="fill-black" /> : <Play size={18} className="fill-black" />}
                      {isRecording ? 'Stop Recording' : 'Start Recording'}
                    </button>

                    {isRecording && (
                      <button 
                        onClick={togglePause}
                        className="bg-gray-800 text-white border border-gray-700 rounded-full font-medium px-6 sm:px-8 py-2.5 sm:py-3 flex items-center gap-2 hover:bg-gray-700 transition-colors animate-blur-fade-up" 
                        style={{ animationDelay: '650ms' }}
                      >
                        {isPaused ? <Play size={18} /> : <Pause size={18} />}
                        {isPaused ? 'Resume' : 'Pause'}
                      </button>
                    )}
                    
                    <button 
                      onClick={() => setShowFeatures(true)}
                      className="rounded-full font-medium liquid-glass px-6 sm:px-8 py-2.5 sm:py-3 flex items-center gap-2 animate-blur-fade-up hover:bg-white/10 transition-colors" 
                      style={{ animationDelay: '700ms' }}
                    >
                      Learn More
                    </button>

                    <button 
                      onClick={() => setShowSettings(true)}
                      className="rounded-full font-medium liquid-glass px-6 sm:px-8 py-2.5 sm:py-3 flex items-center gap-2 animate-blur-fade-up hover:bg-white/10 transition-colors" 
                      style={{ animationDelay: '750ms' }}
                    >
                      <Settings2 size={18} />
                      Settings
                    </button>
                 </div>
              </div>
           </div>
        </div>

      </div>

      {/* --- MODALS (z-100) --- */}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowSettings(false)} />
          <div className="relative bg-gray-900/90 backdrop-blur-xl border border-white/10 rounded-3xl p-6 w-full max-w-sm shadow-2xl animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-semibold">Settings</h3>
              <button onClick={() => setShowSettings(false)} className="p-2 rounded-full hover:bg-white/10 transition-colors">
                <X size={20} />
              </button>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-3">
                <label className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Video Source</label>
                <div className="grid grid-cols-2 gap-3">
                  {canRecordScreen && (
                    <button
                      onClick={() => setVideoSource('screen')}
                      className={`py-2 rounded-xl border text-sm font-medium transition-colors ${
                        videoSource === 'screen' ? 'bg-white text-black border-white' : 'border-white/10 hover:bg-white/5'
                      }`}
                    >
                      Screen
                    </button>
                  )}
                  <button
                    onClick={() => setVideoSource('camera')}
                    className={`py-2 rounded-xl border text-sm font-medium transition-colors ${
                      videoSource === 'camera' ? 'bg-white text-black border-white' : 'border-white/10 hover:bg-white/5'
                    } ${!canRecordScreen ? 'col-span-2' : ''}`}
                  >
                    Camera
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {includeAudio ? <Mic size={18} /> : <MicOff size={18} className="text-gray-500" />}
                  <span>System Audio</span>
                </div>
                <button
                  onClick={() => setIncludeAudio(!includeAudio)}
                  className={`w-12 h-6 rounded-full transition-colors relative ${includeAudio ? 'bg-white' : 'bg-gray-700'}`}
                >
                  <div className={`w-4 h-4 bg-black rounded-full absolute top-1 transition-all ${includeAudio ? 'left-7' : 'left-1 bg-white'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Sparkles size={18} className={hdrMode ? 'text-yellow-400' : 'text-gray-500'} />
                  <div>
                    <span className="block font-medium">HDR Quality</span>
                    <span className="text-xs text-gray-500 block">4K resolution & higher bitrate</span>
                  </div>
                </div>
                <button
                  onClick={() => setHdrMode(!hdrMode)}
                  className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${hdrMode ? 'bg-white' : 'bg-gray-700'}`}
                >
                  <div className={`w-4 h-4 bg-black rounded-full absolute top-1 transition-all ${hdrMode ? 'left-7' : 'left-1 bg-white'}`} />
                </button>
              </div>

              <div className="space-y-3">
                <label className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Frame Rate</label>
                <div className="grid grid-cols-3 gap-3">
                  {[30, 60, 90].map((val) => (
                    <button
                      key={val}
                      onClick={() => setFps(val)}
                      className={`py-2 rounded-xl border text-sm font-medium transition-colors ${
                        fps === val ? 'bg-white text-black border-white' : 'border-white/10 hover:bg-white/5'
                      }`}
                    >
                      {val} FPS
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <label className="text-sm text-gray-400 uppercase tracking-wider font-semibold">Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 appearance-none focus:outline-none focus:border-white/30"
                >
                  {supportedFormats.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Preview Modal (After Recording) */}
      {videoUrl && !isRecording && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-8">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-xl" />
          <div className="relative w-full max-w-4xl bg-gray-900 border border-white/10 rounded-3xl overflow-hidden shadow-2xl animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            <div className="p-4 border-b border-white/10 flex items-center justify-between bg-black/50">
               <div className="flex items-center gap-3">
                 <Video className="text-emerald-400" size={20} />
                 <span className="font-medium">Recording Complete</span>
               </div>
               <span className="font-mono text-gray-400 text-sm">{formatTime(recordingTime)}</span>
            </div>
            
            <div className="aspect-video bg-black flex items-center justify-center p-4">
               <video src={videoUrl} controls className="max-w-full max-h-full rounded-lg border border-white/10 shadow-lg" />
            </div>

            <div className="p-4 sm:p-6 flex flex-col gap-4 bg-black/50 border-t border-white/10">
               <div>
                 <label className="block text-sm text-gray-400 mb-2 font-medium">Recording Title</label>
                 <input 
                   type="text" 
                   value={previewTitle}
                   onChange={(e) => setPreviewTitle(e.target.value)}
                   className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-white/30"
                   placeholder="Enter video title..."
                 />
               </div>
               <div className="flex flex-wrap gap-4 mt-2">
                 <button onClick={handleDownload} className="flex-1 bg-white text-black font-medium py-3 rounded-full flex items-center justify-center gap-2 hover:bg-gray-200 transition-colors">
                   <Download size={18} /> Save & Download
                 </button>
                 <button onClick={() => { setVideoUrl(null); setRecordingTime(0); chunksRef.current = []; setPreviewTitle(""); }} className="flex-1 bg-gray-800 text-white font-medium py-3 rounded-full flex items-center justify-center gap-2 hover:bg-gray-700 transition-colors">
                   <Trash2 size={18} /> Discard
                 </button>
               </div>
            </div>
          </div>
        </div>
      )}

      {/* Gallery Modal */}
      {showGallery && (
        <div className="fixed inset-0 z-[100] flex flex-col p-4 sm:p-8">
          <div className="absolute inset-0 bg-black/90 backdrop-blur-2xl" onClick={() => setShowGallery(false)} />
          <div className="relative flex-1 flex flex-col max-w-6xl mx-auto w-full animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-3">
                <Film size={28} />
                <h2 className="text-2xl sm:text-3xl font-normal tracking-tight">Your Gallery</h2>
              </div>
              <button onClick={() => setShowGallery(false)} className="p-3 rounded-full liquid-glass hover:bg-white/10 transition-colors">
                <X size={24} />
              </button>
            </div>

            {savedVideos.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-gray-500">
                <Film size={48} className="mb-4 opacity-50" />
                <p>No recordings yet.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 overflow-y-auto pb-12">
                {savedVideos.map((video) => (
                  <div key={video.id} className="bg-gray-900 border border-white/10 rounded-2xl overflow-hidden group">
                    <div className="relative aspect-video bg-black">
                      <video src={video.url} controls className="w-full h-full object-contain" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-4 pointer-events-none">
                        <span className="text-xs font-mono font-medium">{formatTime(video.duration)}</span>
                      </div>
                    </div>
                    <div className="p-4 flex items-center justify-between">
                      <div className="truncate flex-1 mr-4">
                        <p className="text-sm font-medium truncate" title={video.name}>{video.name}</p>
                        <p className="text-xs text-gray-500 mt-1">{new Date(video.createdAt).toLocaleDateString()}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={() => { 
                            setEditingVideo(video); 
                            const nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.')) || video.name;
                            setEditTitle(nameWithoutExt); 
                          }} 
                          className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
                          title="Edit Video"
                        >
                          <Scissors size={16} />
                        </button>
                        <a href={video.url} download={video.name} className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors" title="Download">
                          <Download size={16} />
                        </a>
                        <button onClick={() => handleDeleteSaved(video.id)} className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg transition-colors" title="Delete">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Features Modal */}
      {showFeatures && (
        <div className="fixed inset-0 z-[100] flex flex-col p-4 sm:p-8">
          <div className="absolute inset-0 bg-black/90 backdrop-blur-2xl" onClick={() => setShowFeatures(false)} />
          <div className="relative flex-1 flex flex-col max-w-5xl mx-auto w-full animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            
            <div className="flex items-center justify-between mb-8 sm:mb-12">
              <div className="flex items-center gap-3">
                <MonitorPlay size={28} />
                <h2 className="text-2xl sm:text-3xl font-normal tracking-tight">Pro Features</h2>
              </div>
              <button onClick={() => setShowFeatures(false)} className="p-3 rounded-full liquid-glass hover:bg-white/10 transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 overflow-y-auto pb-12">
              
              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <Monitor size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">Versatile Capture</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Record your entire screen, a specific application window, or a single browser tab with perfect clarity and no watermark.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <Mic size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">System Audio</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Capture internal system audio flawlessly. Perfect for recording meetings, gameplay, or video presentations.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <Settings2 size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">Custom Settings</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Choose between 30 FPS for smooth everyday recording or 60 FPS for high-motion content. Export in WebM or MP4 format.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <Film size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">Built-in Gallery</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Access your past recordings instantly. Videos are saved directly to your browser's local storage for quick retrieval.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <CloudOff size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">100% Private</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Processing happens entirely on your device using native browser APIs. No videos are ever uploaded to any external server.
                </p>
              </div>

              <div className="bg-white/5 border border-white/10 p-6 sm:p-8 rounded-3xl backdrop-blur-md">
                <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center mb-6">
                  <Download size={24} className="text-white" />
                </div>
                <h3 className="text-xl font-medium mb-3">Instant Export</h3>
                <p className="text-gray-400 leading-relaxed text-sm">
                  Download your recordings immediately with one click. No processing queues, no waiting times, just your video ready to go.
                </p>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Edit Video Modal */}
      {editingVideo && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-xl" onClick={() => setEditingVideo(null)} />
          <div className="relative w-full max-w-md bg-gray-900 border border-white/10 rounded-3xl overflow-hidden shadow-2xl animate-blur-fade-up" style={{ animationDelay: '0ms' }}>
            <div className="p-6">
              <h3 className="text-xl font-semibold mb-4">Edit & Trim Video</h3>
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-2">Video Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-white/30"
                    placeholder="Enter new title..."
                    disabled={isTrimming}
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-2">Trim Video</label>
                  <div className="relative h-24 bg-black rounded-xl border border-white/10 overflow-hidden mb-3">
                    <video 
                      ref={trimVideoRef}
                      src={editingVideo.url} 
                      className="absolute inset-0 w-full h-full object-cover opacity-40"
                      muted
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        if (trimVideoRef.current) {
                           trimVideoRef.current.currentTime = (trimStart / 100) * trimVideoRef.current.duration;
                        }
                      }}
                    />
                    <div className="absolute inset-y-0 z-10 pointer-events-none border-y-2 border-white bg-white/10 transition-all duration-200" style={{ left: `${trimStart}%`, width: `${trimEnd - trimStart}%` }}>
                       <div className="absolute top-0 bottom-0 left-0 w-1 bg-white" />
                       <div className="absolute top-0 bottom-0 right-0 w-1 bg-white" />
                    </div>
                  </div>
                  
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <span className="text-xs text-gray-500 mb-1 block">Start Position</span>
                      <input 
                        type="range" 
                        min="0" 
                        max={trimEnd - 1} 
                        value={trimStart} 
                        onChange={(e) => {
                           setTrimStart(Number(e.target.value));
                           if (trimVideoRef.current) trimVideoRef.current.currentTime = (Number(e.target.value) / 100) * trimVideoRef.current.duration;
                        }}
                        className="w-full accent-white"
                        disabled={isTrimming}
                      />
                    </div>
                    <div className="flex-1">
                      <span className="text-xs text-gray-500 mb-1 block">End Position</span>
                      <input 
                        type="range" 
                        min={trimStart + 1} 
                        max="100" 
                        value={trimEnd} 
                        onChange={(e) => {
                           setTrimEnd(Number(e.target.value));
                           if (trimVideoRef.current) trimVideoRef.current.currentTime = (Number(e.target.value) / 100) * trimVideoRef.current.duration;
                        }}
                        className="w-full accent-white"
                        disabled={isTrimming}
                      />
                    </div>
                  </div>
                  
                  {isTrimming && (
                    <div className="mt-4 p-3 bg-white/5 rounded-lg border border-white/10">
                      <div className="flex items-center justify-between text-xs mb-2">
                        <span className="text-gray-400">Processing trim (real-time)...</span>
                        <span className="font-mono font-medium">{Math.round(trimProgress)}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-black rounded-full overflow-hidden">
                        <div className="h-full bg-white transition-all duration-300" style={{ width: `${trimProgress}%` }} />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setEditingVideo(null)}
                    disabled={isTrimming}
                    className="flex-1 py-3 rounded-full font-medium border border-white/10 hover:bg-white/5 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      if (trimStart > 0 || trimEnd < 100) {
                        await handleTrimAndSave();
                      } else {
                        // Just rename
                        if (editingVideo && editTitle.trim()) {
                          const ext = editingVideo.name.substring(editingVideo.name.lastIndexOf('.'));
                          const newName = `${editTitle.trim()}${ext}`;
                          const updated = await updateVideoInDB(editingVideo.id, { name: newName });
                          if (updated) {
                            setSavedVideos(prev => prev.map(v => v.id === updated.id ? updated : v));
                          }
                          setEditingVideo(null);
                        }
                      }
                    }}
                    disabled={isTrimming}
                    className="flex-1 py-3 rounded-full font-medium bg-white text-black hover:bg-gray-200 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isTrimming ? (
                      <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                    ) : (
                      'Save Changes'
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

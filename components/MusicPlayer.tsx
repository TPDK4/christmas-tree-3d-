import React, { useState, useRef, useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { ActiveTrack, MusicSourceType } from '../types';

export interface MusicPlayerProps {
  track?: ActiveTrack | null;
  onTrackChange?: (track: ActiveTrack | null) => void;
}

export const DEFAULT_CHRISTMAS_TRACK: ActiveTrack = {
  type: 'youtube',
  url: 'https://www.youtube.com/watch?v=iDXRKHY7mJA',
  embedId: 'iDXRKHY7mJA',
  title: 'Last Christmas',
};

// Parse URL from YouTube (Videos, Playlists, Live Streams, Timestamps), SoundCloud, Spotify, ZingMP3, or direct audio
export const parseMusicUrl = (rawUrl: string): ActiveTrack | null => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // 1. YouTube Playlist ID (e.g. ?list=PL... or &list=PL...)
  const ytPlaylistMatch = trimmed.match(/[?&]list=([\w-]+)/i);
  const playlistId = ytPlaylistMatch ? ytPlaylistMatch[1] : undefined;

  // 2. YouTube Video ID (watch?v=, youtu.be/, embed/, v/, live/, shorts/)
  const ytRegex = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|live\/|shorts\/))([\w-]{11})/i;
  const ytMatch = trimmed.match(ytRegex);

  // Parse start timestamp (e.g., ?t=3600, &t=1h20m15s, ?start=180)
  let startTime: number | undefined;
  const tMatch = trimmed.match(/[?&](?:t|start)=([^&#]+)/i);
  if (tMatch && tMatch[1]) {
    const tVal = tMatch[1];
    if (/^\d+$/.test(tVal)) {
      startTime = parseInt(tVal, 10);
    } else {
      let seconds = 0;
      const hMatch = tVal.match(/(\d+)h/i);
      const mMatch = tVal.match(/(\d+)m/i);
      const sMatch = tVal.match(/(\d+)s/i);
      if (hMatch) seconds += parseInt(hMatch[1], 10) * 3600;
      if (mMatch) seconds += parseInt(mMatch[1], 10) * 60;
      if (sMatch) seconds += parseInt(sMatch[1], 10);
      if (seconds > 0) startTime = seconds;
    }
  }

  // A. YouTube video (with optional playlist and start time)
  if (ytMatch && ytMatch[1]) {
    return {
      type: 'youtube',
      url: trimmed,
      embedId: ytMatch[1],
      playlistId: playlistId,
      startTime: startTime,
      title: playlistId ? 'YouTube Playlist / Video' : 'YouTube Music',
    };
  }

  // B. Pure YouTube playlist link without individual video
  if (playlistId) {
    return {
      type: 'youtube',
      url: trimmed,
      embedId: 'videoseries',
      playlistId: playlistId,
      title: 'YouTube Playlist (Phát liên tục)',
    };
  }

  // 3. SoundCloud (Supports 1h-3h DJ sets, long mixes, playlists)
  if (trimmed.includes('soundcloud.com/')) {
    return {
      type: 'soundcloud',
      url: trimmed,
      embedId: trimmed,
      title: 'SoundCloud Music / Mix',
    };
  }

  // 4. Spotify
  const spotifyRegex = /open\.spotify\.com\/(track|playlist|album)\/([a-zA-Z0-9]+)/i;
  const spotifyMatch = trimmed.match(spotifyRegex);
  if (spotifyMatch && spotifyMatch[1] && spotifyMatch[2]) {
    return {
      type: 'spotify',
      url: trimmed,
      embedId: spotifyMatch[2],
      extraType: spotifyMatch[1] as 'track' | 'playlist' | 'album',
      title: `Spotify ${spotifyMatch[1].toUpperCase()}`,
    };
  }

  // 5. ZingMP3
  const zingRegex = /zingmp3\.vn\/(?:bai-hat\/[^/]+\/|embed\/song\/|song\/)?([A-Z0-9]{8,12})(?:\.html)?/i;
  const zingMatch = trimmed.match(zingRegex);
  if (trimmed.includes('zingmp3.vn') && zingMatch && zingMatch[1]) {
    return {
      type: 'zing',
      url: trimmed,
      embedId: zingMatch[1],
      title: 'ZingMP3 Track',
    };
  }

  // 6. Direct Audio (.mp3, .ogg, .wav, .m4a, .aac, or URL containing audio)
  const audioExtensions = /\.(mp3|ogg|wav|m4a|aac)(\?.*)?$/i;
  if (audioExtensions.test(trimmed) || trimmed.startsWith('data:audio/') || trimmed.startsWith('blob:')) {
    return {
      type: 'audio',
      url: trimmed,
      embedId: '',
      title: trimmed.split('/').pop()?.split('?')[0] || 'Audio Track',
    };
  }

  // 7. Fallback as generic audio stream if URL looks like an HTTP stream
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return {
      type: 'audio',
      url: trimmed,
      embedId: '',
      title: 'Online Audio Stream',
    };
  }

  return null;
};

export const getYouTubeEmbedUrl = (track: ActiveTrack): string => {
  const params = new URLSearchParams();
  params.set('autoplay', '1');
  params.set('enablejsapi', '1');
  params.set('playsinline', '1');
  params.set('controls', '1');
  params.set('rel', '0');

  // If YouTube playlist is provided
  if (track.playlistId) {
    params.set('list', track.playlistId);
  } else if (track.embedId && track.embedId !== 'videoseries') {
    // Loop the video continuously forever so long music never stops
    params.set('loop', '1');
    params.set('playlist', track.embedId);
  }

  // Start timestamp
  if (track.startTime && track.startTime > 0) {
    params.set('start', String(track.startTime));
  }

  const baseId = track.embedId || 'videoseries';
  return `https://www.youtube-nocookie.com/embed/${baseId}?${params.toString()}`;
};

export const MusicPlayer: React.FC<MusicPlayerProps> = ({ track, onTrackChange }) => {
  const { t, language } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [inputUrl, setInputUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  // Default is 'Last Christmas'
  const [activeTrack, setActiveTrack] = useState<ActiveTrack | null>(track || DEFAULT_CHRISTMAS_TRACK);
  const [isPlaying, setIsPlaying] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);

  const triggerPlayMusic = () => {
    setIsPlaying(true);

    if (activeTrack?.type === 'youtube' && ytIframeRef.current) {
      try {
        ytIframeRef.current.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'unMute', args: '' }),
          '*'
        );
        ytIframeRef.current.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: '' }),
          '*'
        );
      } catch (e) {
        console.warn('YouTube play command error:', e);
      }
    } else if (activeTrack?.type === 'audio' && audioRef.current) {
      audioRef.current.play().catch((err) => {
        console.warn('Audio play error:', err);
      });
    }
  };

  // Sync with track prop if provided (e.g. from shared link or parent)
  useEffect(() => {
    if (track) {
      setActiveTrack(track);
      setIsPlaying(true);

      const tryInitialAutoplay = () => {
        if (track.type === 'audio' && audioRef.current) {
          audioRef.current.src = track.url;
          audioRef.current.play().catch((err) => {
            console.warn('Audio autoplay blocked, will start on user gesture:', err);
          });
        } else if (track.type === 'youtube' && ytIframeRef.current) {
          try {
            ytIframeRef.current.contentWindow?.postMessage(
              JSON.stringify({ event: 'command', func: 'unMute', args: '' }),
              '*'
            );
            ytIframeRef.current.contentWindow?.postMessage(
              JSON.stringify({ event: 'command', func: 'playVideo', args: '' }),
              '*'
            );
          } catch (e) {}
        }
      };

      setTimeout(tryInitialAutoplay, 300);
      setTimeout(tryInitialAutoplay, 1200);
    } else if (track === null) {
      setActiveTrack(null);
      setIsPlaying(false);
      if (audioRef.current) {
        audioRef.current.pause();
      }
    }
  }, [track]);

  // Real YouTube player state (-1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued)
  const ytStateRef = useRef<number>(-1);
  // True when the user paused the video themselves via the YouTube controls
  const ytUserPausedRef = useRef(false);
  // Whether music has really played with sound at least once (so resuming is allowed by the browser)
  const hasPlayedRef = useRef(false);
  // True when the user paused the native audio with our own Pause button
  const audioUserPausedRef = useRef(false);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  // Resume immediately (and re-check shortly after) when the browser pauses the music on its own
  const schedulePauseRecovery = () => {
    [150, 600, 1500].forEach((ms) =>
      setTimeout(() => resumeIfStoppedRef.current(null, true), ms)
    );
  };

  // Listen to state reports from the YouTube iframe so we know if the music actually stopped
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only accept messages coming from our own YouTube iframe
      if (!ytIframeRef.current || event.source !== ytIframeRef.current?.contentWindow) return;
      let data: any;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      let state: number | undefined;
      if (data?.event === 'onStateChange' && typeof data.info === 'number') state = data.info;
      else if (data?.event === 'infoDelivery' && typeof data.info?.playerState === 'number') state = data.info.playerState;
      if (state === undefined || state === ytStateRef.current) return;

      ytStateRef.current = state;
      if (state === 1) {
        ytUserPausedRef.current = false;
        hasPlayedRef.current = true;
        setIsPlaying(true);
      } else if (state === 2) {
        // Only a real user pause if the popup (with YouTube controls) is open AND focus is inside the iframe.
        // Otherwise it was the browser pausing it (e.g. while opening/closing photos) -> auto-resume.
        ytUserPausedRef.current = isOpenRef.current && document.activeElement === ytIframeRef.current;
        schedulePauseRecovery();
        setIsPlaying(false);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Handshake so the YouTube iframe starts sending state updates (retry: the player may not be ready on load)
  const handleYtIframeLoad = () => {
    ytStateRef.current = -1;
    ytUserPausedRef.current = false;
    const subscribe = () => {
      const win = ytIframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(JSON.stringify({ event: 'listening', id: 'xmas-music', channel: 'widget' }), '*');
      win.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
    };
    subscribe();
    setTimeout(subscribe, 600);
    setTimeout(subscribe, 1800);
  };

  // Latest-closure ref so the global listener below never goes stale
  const resumeIfStoppedRef = useRef<(target: EventTarget | null, automatic?: boolean) => void>(() => {});
  resumeIfStoppedRef.current = (target, automatic = false) => {
    if (!activeTrack) return;
    // Ignore interactions with the music player UI itself
    if (target instanceof Node && containerRef.current?.contains(target)) return;
    // Without a user gesture, only resume music that has already played (browser autoplay rules)
    if (automatic && !hasPlayedRef.current) return;

    if (activeTrack.type === 'youtube') {
      const state = ytStateRef.current;
      if (state === 1 || state === 3 || ytUserPausedRef.current) return;
      triggerPlayMusic();
    } else if (activeTrack.type === 'audio') {
      if (audioRef.current && audioRef.current.paused && !audioUserPausedRef.current) triggerPlayMusic();
    } else if (!automatic && !isPlaying) {
      triggerPlayMusic();
    }
  };

  // Watchdog: every 2s, bring the music back if the browser paused it (no tap needed)
  useEffect(() => {
    if (!activeTrack || (activeTrack.type !== 'youtube' && activeTrack.type !== 'audio')) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return; // don't fight the browser when the tab is hidden
      resumeIfStoppedRef.current(null, true);
    }, 2000);
    return () => window.clearInterval(id);
  }, [activeTrack]);

  // Resume as soon as the tab/app comes back to the foreground
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedulePauseRecovery();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Global user interaction listener: start music on first touch/click, and resume it on any later
  // touch/click if the browser stopped it (e.g. while opening photos). Not `once`, so it keeps working.
  useEffect(() => {
    if (!activeTrack) return;

    const onUserInteraction = (e: Event) => resumeIfStoppedRef.current(e.target);

    window.addEventListener('pointerdown', onUserInteraction);
    window.addEventListener('touchstart', onUserInteraction);
    window.addEventListener('keydown', onUserInteraction);

    return () => {
      window.removeEventListener('pointerdown', onUserInteraction);
      window.removeEventListener('touchstart', onUserInteraction);
      window.removeEventListener('keydown', onUserInteraction);
    };
  }, [activeTrack]);

  const [volume, setVolume] = useState<number>(() => {
    const saved = localStorage.getItem('christmas_music_volume');
    return saved ? parseFloat(saved) : 0.7;
  });

  // Sync volume with audio element
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
    localStorage.setItem('christmas_music_volume', String(volume));
  }, [volume]);

  // Click outside to close popup without stopping music
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handlePlayFromInput = () => {
    setErrorMsg('');
    if (!inputUrl.trim()) return;

    const parsed = parseMusicUrl(inputUrl);
    if (!parsed) {
      setErrorMsg(t('musicInvalidLink'));
      return;
    }

    playTrack(parsed);
    setInputUrl('');
  };

  const playTrack = (selected: ActiveTrack) => {
    setActiveTrack(selected);
    setIsPlaying(true);
    setErrorMsg('');
    onTrackChange?.(selected);

    // If direct audio, play native element synchronously within user gesture
    if (selected.type === 'audio') {
      if (audioRef.current) {
        audioRef.current.src = selected.url;
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch((err) => {
          console.warn('Audio play autoplay error:', err);
        });
      }
    } else {
      // Pause native audio if switching to iframe embed
      if (audioRef.current) {
        audioRef.current.pause();
      }
    }
  };

  const handleStop = () => {
    audioUserPausedRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setActiveTrack(null);
    setIsPlaying(false);
    onTrackChange?.(null);
  };

  const handleTogglePlayPause = () => {
    if (!activeTrack) return;

    if (activeTrack.type === 'audio' && audioRef.current) {
      if (isPlaying) {
        audioUserPausedRef.current = true;
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioUserPausedRef.current = false;
        audioRef.current.play().then(() => setIsPlaying(true)).catch(console.error);
      }
    } else {
      setIsPlaying(!isPlaying);
    }
  };

  return (
    <div ref={containerRef} className="relative select-none font-sans">
      {/* Hidden Native Audio Element for Direct MP3 / Audio streams */}
      <audio
        ref={audioRef}
        loop
        onPlay={() => {
          hasPlayedRef.current = true;
          audioUserPausedRef.current = false;
          setIsPlaying(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          // Paused by the browser, not by our Pause/Stop button -> bring it back
          if (!audioUserPausedRef.current) schedulePauseRecovery();
        }}
        onError={() => setErrorMsg('Không thể phát tệp âm thanh này')}
      />

      {/* Floating Music Button (Luxury Gold Glassmorphism) */}
      <button
        onClick={() => {
          if (!isPlaying && activeTrack) {
            triggerPlayMusic();
          }
          setIsOpen((prev) => !prev);
        }}
        title={t('musicTooltip')}
        className={`group relative flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border backdrop-blur-md transition-all duration-300 cursor-pointer ${
          isPlaying
            ? 'border-[#D4AF37] bg-[#D4AF37]/25 text-[#F5E6BF] shadow-[0_0_18px_rgba(212,175,55,0.45)]'
            : activeTrack
            ? 'border-[#D4AF37] bg-black/90 text-[#D4AF37] hover:text-[#F5E6BF] shadow-[0_0_15px_rgba(212,175,55,0.35)] animate-pulse'
            : 'border-[#D4AF37]/50 bg-black/85 hover:bg-[#D4AF37]/20 text-[#D4AF37] hover:text-[#F5E6BF] shadow-[0_0_10px_rgba(0,0,0,0.5)]'
        }`}
      >
        {/* Animated Equalizer Wave / Music Note */}
        {isPlaying ? (
          <div className="flex items-end gap-[2px] h-3.5 py-0.5">
            <span className="w-[3px] bg-amber-400 rounded-full animate-[bounce_0.8s_infinite] h-2"></span>
            <span className="w-[3px] bg-yellow-300 rounded-full animate-[bounce_0.6s_infinite_0.2s] h-3.5"></span>
            <span className="w-[3px] bg-amber-300 rounded-full animate-[bounce_0.9s_infinite_0.4s] h-2.5"></span>
          </div>
        ) : (
          <span className="text-sm group-hover:scale-110 transition-transform">
            {activeTrack ? '▶' : '🎵'}
          </span>
        )}

        <span className="text-xs font-semibold tracking-wide">
          {isPlaying ? t('musicBtn') : activeTrack ? (language === 'vi' ? 'Bật nhạc' : 'Play Music') : t('musicBtn')}
        </span>

        {/* Small Active Dot */}
        {isPlaying && (
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse ml-0.5"></span>
        )}
      </button>

      {/* 
        Music Controller Dropdown Modal 
        CRITICAL: Never conditionally unmount this modal with {isOpen && (...)}.
        Instead, toggle visibility via opacity and pointer-events so that YouTube, Spotify, ZingMP3 iframes
        and HTML5 audio CONTINUE PLAYING smoothly in the background when the user closes the popup!
      */}
      <div
        className={`fixed top-14 left-3 right-3 sm:left-auto sm:right-0 sm:absolute sm:top-10 w-auto sm:w-[340px] md:w-[380px] max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto custom-scrollbar p-3.5 sm:p-4 bg-black/95 backdrop-blur-xl border-2 border-[#D4AF37] rounded-xl shadow-[0_0_35px_rgba(212,175,55,0.4)] z-50 text-[#F5E6BF] transition-all duration-200 origin-top sm:origin-top-right ${
          isOpen
            ? 'opacity-100 scale-100 pointer-events-auto'
            : 'opacity-0 scale-95 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#D4AF37]/30">
          <div className="flex items-center gap-2">
            <span className="text-base">🎶</span>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5E6BF]">
              {t('musicTitle')}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            {/* Playing Badge */}
            {isPlaying && (
              <span className="flex items-center gap-1 text-[9px] text-emerald-300 bg-emerald-950/70 border border-emerald-500/40 px-1.5 py-0.5 rounded-full font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                {language === 'vi' ? 'Đang phát' : 'Playing'}
              </span>
            )}

            {/* Close button: Only closes/hides the popup, DOES NOT stop playback! */}
            <button
              onClick={() => setIsOpen(false)}
              className="w-5 h-5 rounded flex items-center justify-center text-[#D4AF37] hover:text-white hover:bg-white/10 transition-colors cursor-pointer text-xs"
              title={language === 'vi' ? 'Đóng bảng (Nhạc vẫn tiếp tục phát)' : 'Close popup (Music keeps playing)'}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Helpful notice to user */}
        <div className="mb-2.5 px-2 py-1 rounded bg-[#D4AF37]/10 border border-[#D4AF37]/20 flex items-center gap-1.5 text-[10px] text-[#F5E6BF]/80">
          <span>💡</span>
          <span>{language === 'vi' ? 'Nhạc vẫn phát liên tục khi bạn đóng bảng' : 'Music keeps playing when you close this popup'}</span>
        </div>

        {/* URL Input Bar */}
        <div className="space-y-1.5 mb-3">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handlePlayFromInput()}
              placeholder={t('musicInputPlaceholder')}
              className="flex-1 bg-white/5 border border-[#D4AF37]/40 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] transition-all"
            />
            <button
              onClick={handlePlayFromInput}
              className="px-3 py-1.5 bg-[#D4AF37] hover:bg-[#f3cc52] text-black font-semibold text-xs rounded-lg transition-all shadow-[0_0_10px_rgba(212,175,55,0.3)] hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap"
            >
              {t('musicPlayBtn')}
            </button>
          </div>

          <p className="text-[10px] text-[#D4AF37]/80">
            {t('musicSupportedHint')}
          </p>

          <div className="px-2 py-1.5 rounded-lg bg-[#D4AF37]/10 border border-[#D4AF37]/25 text-[10px] text-[#F5E6BF]/90 flex items-start gap-1.5 leading-relaxed">
            <span className="flex-shrink-0 text-xs">✨</span>
            <span>
              {language === 'vi'
                ? 'Hỗ trợ video dài 1-10 tiếng, playlist & live 24/7. Nếu gặp video bị chủ kênh tắt quyền nhúng (Error 150), bạn hãy chọn một video dài khác hoặc chọn danh sách có sẵn bên dưới nhé!'
                : 'Supports hours-long mixes, playlists & 24/7 live streams. If a creator disables embedding for a video, simply select another long mix!'}
            </span>
          </div>

          {errorMsg && (
            <p className="text-[11px] text-rose-400 bg-rose-950/40 px-2 py-1 rounded border border-rose-500/30">
              ⚠️ {errorMsg}
            </p>
          )}
        </div>

        {/* Active Player Display Area */}
        {activeTrack ? (
          <div className="mb-3 p-2.5 rounded-lg bg-white/5 border border-[#D4AF37]/30">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm">
                  {activeTrack.type === 'youtube' && '🔴'}
                  {activeTrack.type === 'soundcloud' && '🟠'}
                  {activeTrack.type === 'spotify' && '🟢'}
                  {activeTrack.type === 'zing' && '🟣'}
                  {activeTrack.type === 'audio' && '🎵'}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-[#F5E6BF] truncate">
                    {activeTrack.title}
                  </span>
                  <span className="text-[10px] text-gray-400">
                    {activeTrack.type === 'youtube' && (activeTrack.playlistId ? 'YouTube Playlist' : t('musicPlatformYoutube'))}
                    {activeTrack.type === 'soundcloud' && 'SoundCloud Mix'}
                    {activeTrack.type === 'spotify' && t('musicPlatformSpotify')}
                    {activeTrack.type === 'zing' && t('musicPlatformZing')}
                    {activeTrack.type === 'audio' && t('musicPlatformAudio')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                {/* Stop Button - Completely stops the music */}
                <button
                  onClick={handleStop}
                  title={language === 'vi' ? 'Tắt / Dừng hẳn nhạc' : 'Stop music completely'}
                  className="px-2 py-1 rounded-md bg-red-950/60 hover:bg-red-900 border border-red-500/40 text-red-300 hover:text-white transition-colors cursor-pointer text-xs font-semibold flex items-center gap-1"
                >
                  <span>⏹</span>
                  <span className="text-[10px]">{t('musicStopBtn')}</span>
                </button>
              </div>
            </div>

            {/* YouTube Embedded Player - stays mounted continuously & loops indefinitely */}
            {activeTrack.type === 'youtube' && (
              <div className="relative w-full aspect-video rounded-md overflow-hidden border border-[#D4AF37]/40 shadow-md">
                <iframe
                  ref={ytIframeRef}
                  onLoad={handleYtIframeLoad}
                  src={getYouTubeEmbedUrl(activeTrack)}
                  title="YouTube Player"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            )}

            {/* Direct Open Link on YouTube in case video has embedding disabled by owner */}
            {activeTrack.type === 'youtube' && (
              <div className="mt-1.5 px-2 py-1 rounded bg-black/40 border border-white/10 flex items-center justify-between text-[10px] text-gray-300">
                <span className="flex items-center gap-1">
                  <span>💡</span>
                  <span>{language === 'vi' ? 'Nếu video báo bị tắt quyền phát ngoài web:' : 'If video disabled for embedding:'}</span>
                </span>
                <a
                  href={activeTrack.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#D4AF37] hover:underline font-semibold"
                >
                  {language === 'vi' ? 'Xem trên YouTube ↗' : 'Watch on YouTube ↗'}
                </a>
              </div>
            )}

            {/* SoundCloud Embedded Player (Ideal for 1-3 hour continuous mixes) */}
            {activeTrack.type === 'soundcloud' && (
              <div className="relative w-full rounded-md overflow-hidden border border-[#D4AF37]/40 shadow-md">
                <iframe
                  src={`https://w.soundcloud.com/player/?url=${encodeURIComponent(activeTrack.url)}&color=%23d4af37&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false`}
                  width="100%"
                  height="120"
                  allow="autoplay"
                  className="rounded-md"
                />
              </div>
            )}

            {/* Spotify Embedded Player */}
            {activeTrack.type === 'spotify' && (
              <div className="relative w-full rounded-md overflow-hidden border border-[#D4AF37]/40">
                <iframe
                  src={`https://open.spotify.com/embed/${activeTrack.extraType || 'track'}/${activeTrack.embedId}?utm_source=generator&theme=0`}
                  width="100%"
                  height="80"
                  allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                  className="rounded-md"
                />
              </div>
            )}

            {/* ZingMP3 Embedded Player */}
            {activeTrack.type === 'zing' && (
              <div className="relative w-full rounded-md overflow-hidden border border-[#D4AF37]/40">
                <iframe
                  src={`https://zingmp3.vn/embed/song/${activeTrack.embedId}?start=true`}
                  width="100%"
                  height="80"
                  allow="autoplay"
                  className="rounded-md"
                />
              </div>
            )}

            {/* Direct Audio Native Controls & Volume */}
            {activeTrack.type === 'audio' && (
              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between gap-3 text-xs">
                <button
                  onClick={handleTogglePlayPause}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#D4AF37]/20 border border-[#D4AF37]/40 hover:bg-[#D4AF37]/35 text-[#F5E6BF] transition-all cursor-pointer"
                >
                  {isPlaying ? '⏸ ' + t('musicPauseBtn') : '▶ ' + t('musicPlayBtn')}
                </button>

                <div className="flex items-center gap-1.5 flex-1 max-w-[130px]">
                  <span className="text-[10px]">🔊</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                    className="w-full accent-[#D4AF37] h-1.5 bg-white/20 rounded cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mb-3 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-center text-[11px] text-gray-400">
            {t('musicNoTrack')}
          </div>
        )}
      </div>
    </div>
  );
};

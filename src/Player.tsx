import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, VideoOff } from 'lucide-react';
import { cameraPortal, type Camera } from '../shared/model';
import CameraDirection from './CameraDirection';

const loadHls = () => import('hls.js');

export function warmHls() {
  const video = document.createElement('video');
  if (!video.canPlayType('application/vnd.apple.mpegurl')) void loadHls().catch(() => {});
}

export type SourceMedia = HTMLImageElement | HTMLVideoElement;
type Props = {
  camera: Camera;
  embed: boolean;
  preview?: boolean;
};

export default function Player({ camera, embed, preview }: Props) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [reason, setReason] = useState('');
  const [playbackOnly,setPlaybackOnly]=useState(false);
  const { url, kind } = camera;
  const insecure = url?.startsWith('http:') && location.protocol === 'https:';
  const allowed = embed && Boolean(url) && kind !== 'unknown' && !insecure;
  const imageStream = kind === 'image' || kind === 'mjpeg';
  const readLabels = preview && !playbackOnly;

  useEffect(() => {
    if (!allowed || !url) return;
    const media = video.current;
    const picture = image.current;
    let cancelled = false;
    let failed = false;
    let timer = 0;
    let disposeHls: (() => void) | undefined;
    let imageUrl: string | undefined;
    const imageController = new AbortController();
    const timeout = window.setTimeout(() => fail('제공기관 영상 응답이 지연됐습니다.'), 16000);
    setStatus('loading');
    function playing() {
      clearTimeout(timeout);
      setStatus('playing');
    }
    function fail(message: string) {
      if (failed || cancelled) return;
      failed = true;
      clearTimeout(timeout);
      clearTimeout(timer);
      imageController.abort();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      disposeHls?.();
      disposeHls = undefined;
      if (media) {
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
      picture?.removeAttribute('src');
      setReason(message);
      setStatus('error');
    }
    const imageError = () => {
      if (kind==='mjpeg' && retryWithoutCors()) return;
      fail('제공기관의 이미지 연결이 끊겼습니다.');
    };
    function loaded() {
      if (!preview || !media) return playing();
      media.play().catch(() => fail('이 기기에서 영상 자동 재생을 시작할 수 없습니다.'));
    }
    function retryWithoutCors() {
      if (cancelled || failed || !readLabels) return false;
      setPlaybackOnly(true);
      setStatus('loading');
      return true;
    }
    const mediaError = () => {
      // Native HLS may allow playback but disallow reading cross-origin pixels.
      if (!disposeHls && retryWithoutCors()) return;
      fail('브라우저가 영상 형식이나 연결을 처리하지 못했습니다.');
    };
    async function updateImage() {
      if (!picture || cancelled || !url) return;
      if (kind === 'mjpeg') {
        picture.src = url;
        return;
      }
      try {
        const response = await fetch(url, {
          cache: 'no-store', signal: AbortSignal.any([imageController.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw new Error('Image request failed');
        const blob = await response.blob();
        if (imageController.signal.aborted) return;
        if (imageUrl) URL.revokeObjectURL(imageUrl);
        imageUrl = URL.createObjectURL(blob);
        picture.src = imageUrl;
      } catch {
        if (!imageController.signal.aborted) fail('이미지 조회에 실패했습니다. 제공기관 연결 또는 CORS 정책을 확인하세요.');
      }
    }
    function imageLoaded() {
      playing();
      if (kind === 'image') timer = window.setTimeout(updateImage, 5000);
    }
    if (picture) {
      picture.addEventListener('load', imageLoaded);
      if (readLabels) picture.crossOrigin='anonymous';
      else picture.removeAttribute('crossorigin');
      picture.addEventListener('error', imageError);
      updateImage();
    }
    if (media) {
      if (readLabels) media.crossOrigin='anonymous';
      else media.removeAttribute('crossorigin');
      media.addEventListener('playing', playing);
      media.addEventListener('loadeddata', loaded);
      media.addEventListener('error', mediaError);
      if (kind !== 'hls' || media.canPlayType('application/vnd.apple.mpegurl')) {
        media.src = url;
      } else {
        loadHls().then(({ default: Hls }) => {
          if (cancelled || failed) return;
          if (!Hls.isSupported()) {
            if (media.canPlayType('application/vnd.apple.mpegurl')) {
              media.src = url;
              return;
            }
            return fail('이 브라우저는 HLS 재생을 지원하지 않습니다.');
          }
          const hls = new Hls({ maxBufferLength: preview ? 6 : 12, backBufferLength: 0,
            ...(preview ? {startLevel:0} : {}) });
          disposeHls = () => hls.destroy();
          hls.on(Hls.Events.ERROR, (_, event) => {
            if (event.fatal) fail(event.type === Hls.ErrorTypes.NETWORK_ERROR
              ? 'HLS 연결에 실패했습니다. 제공기관 서버, URL 만료 또는 CORS 정책을 확인하세요.'
              : '제공기관의 HLS 영상을 디코딩하지 못했습니다.');
          });
          hls.loadSource(url);
          hls.attachMedia(media);
        }).catch(() => { if (!cancelled) fail('HLS 플레이어를 불러오지 못했습니다.'); });
      }
    }
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      clearTimeout(timer);
      imageController.abort();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      disposeHls?.();
      if (picture) {
        picture.removeEventListener('load', imageLoaded);
        picture.removeEventListener('error', imageError);
        picture.removeAttribute('src');
      }
      if (media) {
        media.removeEventListener('playing', playing);
        media.removeEventListener('loadeddata', loaded);
        media.removeEventListener('error', mediaError);
        media.pause();
        media.removeAttribute('src');
        media.load();
      }
    };
  }, [allowed, url, kind, preview, readLabels]);

  const message = !url ? '제공기관 영상 주소 없음'
    : !embed ? '영상 임베드 비활성화'
    : insecure ? 'HTTPS 페이지에서 HTTP 영상 차단'
    : kind === 'unknown' ? '지원 형식을 확인할 수 없음'
    : status === 'error' ? '영상 연결 실패' : '영상 연결 중';
  const details = !embed && url ? '공식 링크에서 영상을 열 수 있습니다.'
    : status === 'error' ? reason : '';
  if (preview) return <>
    <CameraDirection source={readLabels && status==='playing' ? video.current || image.current : null}
      origin={camera.roadPosition ?? camera.position} north={camera.roadNorthBearing} directions={camera.roadDirections}
      ends={camera.roadEnds} mediaReason={!allowed || status==='error' ? '영상 연결 실패'
        : status!=='playing' ? '영상 대기' : '영상 읽기 제한'}/>
    <span className="preview-media" title={!allowed || status==='error' ? reason || message : undefined}>
    {allowed && (imageStream
      ? <img ref={image} alt="" draggable={false}/>
      : <video ref={video} autoPlay muted playsInline disablePictureInPicture/>)}
    {!allowed || status==='error' ? <span className="preview-error"><VideoOff size={19} aria-label="영상 연결 실패"/><small>{reason || message}</small></span> :
      status!=='playing' && <span className="preview-loading"/>}
    </span>
  </>;
  return <>
    <div className="player" aria-label="CCTV 영상">
      {allowed && (imageStream ? <img ref={image} alt={camera.name + ' 교통 상황'} /> : <video ref={video} controls autoPlay muted playsInline />)}
      {status === 'playing' && allowed && <span className="player-connected" role="status">영상 연결됨</span>}
      {(!allowed || status !== 'playing') && <div className="player-state" role="status">
        {status === 'error' ? <AlertCircle size={25} /> : <VideoOff size={25} />}
        <strong>{message}</strong>
        {details && <span>{details}</span>}
      </div>}
    </div>
    <a className="external-button" href={url || cameraPortal} target="_blank" rel="noreferrer">
      {url ? '제공기관 영상 열기' : 'ITS 교통지도 열기'} <ExternalLink size={14} />
    </a>
  </>;
}

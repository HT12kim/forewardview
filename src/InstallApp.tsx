import {useEffect, useRef, useState} from 'react';
import {Share, SquarePlus, X} from 'lucide-react';

interface InstallPrompt extends Event {
  prompt(): Promise<{outcome: 'accepted' | 'dismissed'}>;
}

function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & {standalone?: boolean}).standalone);
}

const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function InstallApp() {
  const dialog = useRef<HTMLDialogElement>(null);
  const prompt = useRef<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(isInstalled);

  useEffect(() => {
    function capture(event: Event) {
      event.preventDefault();
      prompt.current = event as InstallPrompt;
    }
    function onInstall() {
      prompt.current = null;
      dialog.current?.close();
      setInstalled(true);
    }
    window.addEventListener('beforeinstallprompt',capture);
    window.addEventListener('appinstalled',onInstall);
    return () => {
      window.removeEventListener('beforeinstallprompt',capture);
      window.removeEventListener('appinstalled',onInstall);
    };
  },[]);

  async function install() {
    const available = prompt.current;
    if (available) {
      prompt.current = null;
      try {
        if ((await available.prompt()).outcome === 'accepted') setInstalled(true);
        return;
      } catch { /* The browser can invalidate the saved prompt. */ }
    }
    dialog.current?.showModal();
  }

  if (installed) return null;
  return <>
    <button type="button" className="utility theme-button install-button" onClick={install}
      aria-label="홈 화면에 추가" title="홈 화면에 추가">
      <SquarePlus size={17} aria-hidden="true"/>
    </button>
    <dialog ref={dialog} className="install-dialog" aria-labelledby="install-title">
      <div className="install-dialog-header">
        <img src="/icons/aheadcam-192.png" alt="" width={52} height={52}/>
        <h2 id="install-title">홈 화면에 추가</h2>
        <form method="dialog"><button className="icon-button" aria-label="닫기"><X size={20}/></button></form>
      </div>
      {isAppleMobile ? <ol>
        <li>Safari에서 <strong>공유 <Share size={14} aria-hidden="true"/></strong>를 누르세요.</li>
        <li><strong>홈 화면에 추가</strong>를 선택하세요.</li>
        <li>옵션이 표시되면 <strong>웹 앱으로 열기</strong>를 켠 뒤 <strong>추가</strong>를 누르세요.</li>
      </ol> : <p>브라우저 메뉴에서 <strong>홈 화면에 추가</strong> 또는 <strong>앱 설치</strong>를 선택하세요.</p>}
    </dialog>
  </>;
}

import {useEffect, useRef, useState} from 'react';
import {Share, SquarePlus, X} from 'lucide-react';

interface InstallPrompt extends Event {
  prompt(): Promise<{outcome: 'accepted' | 'dismissed'}>;
}

function isInstalled() {
  return matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & {standalone?: boolean}).standalone);
}

export default function InstallApp() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(isInstalled);

  useEffect(() => {
    function capture(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    }
    function onInstall() {
      setPrompt(null);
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
    if (!prompt) return;
    setPrompt(null);
    try {
      if ((await prompt.prompt()).outcome === 'accepted') setInstalled(true);
    } catch { /* Leave the manual instructions available if the prompt expired. */ }
  }

  return <>
    <button type="button" className="utility theme-button install-button" onClick={()=>dialog.current?.showModal()}
      aria-label="홈 화면에 추가" title="홈 화면에 추가" aria-haspopup="dialog">
      <SquarePlus size={17} aria-hidden="true"/>
    </button>
    <dialog ref={dialog} className="install-dialog" aria-labelledby="install-title">
      <div className="install-dialog-header">
        <img src="/icons/aheadcam-192.png" alt="" width={52} height={52}/>
        <h2 id="install-title">홈 화면에 추가</h2>
        <form method="dialog"><button className="icon-button" aria-label="닫기"><X size={20}/></button></form>
      </div>
      {installed && <p className="install-status" role="status">이 기기에 AheadCam이 추가되어 있습니다.</p>}
      <section className="install-platform" aria-labelledby="install-ios">
        <h3 id="install-ios">아이폰 · Safari</h3>
        <ol>
          <li>Safari에서 AheadCam을 열고 <strong>공유 <Share size={14} aria-hidden="true"/></strong>를 누르세요.</li>
          <li><strong>홈 화면에 추가</strong>를 선택하세요.</li>
          <li><strong>웹 앱으로 열기</strong>가 보이면 켠 뒤 <strong>추가</strong>를 누르세요.</li>
        </ol>
      </section>
      <section className="install-platform" aria-labelledby="install-android">
        <h3 id="install-android">안드로이드 · Chrome</h3>
        <ol>
          <li>Chrome에서 AheadCam을 열고 오른쪽 위 <strong>⋮ 메뉴</strong>를 누르세요.</li>
          <li><strong>설치 및 바로가기 만들기</strong>에서 <strong>설치</strong>를 누르세요. Chrome 버전에 따라 <strong>홈 화면에 추가</strong>로 표시될 수 있습니다.</li>
        </ol>
        {prompt && !installed && <button type="button" className="utility install-native" onClick={install}>AheadCam 설치</button>}
      </section>
    </dialog>
  </>;
}

"use client";

import * as React from "react";
import { Camera, CameraOff, LoaderCircle, RefreshCw, X } from "lucide-react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (decodedText: string) => void | Promise<void>;
};

function cameraErrorMessage(error: unknown) {
  const name = error && typeof error === "object" && "name" in error ? String((error as any).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "اسمح للمتصفح باستخدام الكاميرا من إعدادات الموقع، ثم حاول مرة أخرى.";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "لم يتم العثور على كاميرا متصلة بالجهاز.";
  if (name === "NotReadableError" || name === "TrackStartError") return "الكاميرا مستخدمة حاليًا في تطبيق آخر. أغلق التطبيقات التي تستخدمها ثم حاول مرة أخرى.";
  if (name === "OverconstrainedError") return "الكاميرا لا تدعم الإعدادات المطلوبة. جرّب كاميرا أخرى.";
  return error instanceof Error ? error.message : "تعذر تشغيل الكاميرا.";
}

export function CameraQrScannerModal({ isOpen, onClose, onScanSuccess }: Props) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const onScanSuccessRef = React.useRef(onScanSuccess);
  const busyRef = React.useRef(false);
  const lastScanRef = React.useRef<{ value: string; at: number } | null>(null);
  const [starting, setStarting] = React.useState(true);
  const [error, setError] = React.useState("");
  const [cameraReady, setCameraReady] = React.useState(false);
  const [retry, setRetry] = React.useState(0);

  onScanSuccessRef.current = onScanSuccess;

  React.useEffect(() => {
    if (!isOpen) return;
    let active = true;
    let animationFrame = 0;
    let detectInProgress = false;
    let detector: any = null;

    const cleanupStream = () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      }
    };

    const start = async () => {
      setStarting(true);
      setError("");
      setCameraReady(false);
      busyRef.current = false;
      const BarcodeDetectorConstructor = (window as any).BarcodeDetector;
      if (typeof BarcodeDetectorConstructor !== "function") {
        setError("هذا المتصفح لا يدعم قراءة QR بالكاميرا. استخدم قارئ QR كلوحة مفاتيح أو أدخل كود التذكرة يدويًا.");
        setStarting(false);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("الوصول للكاميرا يحتاج إلى HTTPS أو localhost.");
        setStarting(false);
        return;
      }

      try {
        detector = new BarcodeDetectorConstructor({ formats: ["qr_code"] });
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) throw new Error("تعذر تهيئة نافذة الكاميرا.");
        video.srcObject = stream;
        await video.play();
        if (!active) return;
        setCameraReady(true);
        setStarting(false);

        const scan = async () => {
          if (!active) return;
          const currentVideo = videoRef.current;
          if (currentVideo && currentVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !detectInProgress && !busyRef.current) {
            detectInProgress = true;
            try {
              const results = await detector.detect(currentVideo);
              const value = String(results?.[0]?.rawValue || "").trim();
              if (value) {
                const now = Date.now();
                const previous = lastScanRef.current;
                if (!previous || previous.value !== value || now - previous.at > 3500) {
                  lastScanRef.current = { value, at: now };
                  busyRef.current = true;
                  try {
                    await Promise.resolve(onScanSuccessRef.current(value));
                  } finally {
                    window.setTimeout(() => { busyRef.current = false; }, 900);
                  }
                }
              }
            } catch {
              // Empty or partially decoded video frames are normal during scanning.
            } finally {
              detectInProgress = false;
            }
          }
          if (active) animationFrame = window.requestAnimationFrame(scan);
        };
        animationFrame = window.requestAnimationFrame(scan);
      } catch (cause) {
        if (active) {
          setError(cameraErrorMessage(cause));
          setStarting(false);
          setCameraReady(false);
        }
        cleanupStream();
      }
    };

    void start();
    return () => {
      active = false;
      cleanupStream();
    };
  }, [isOpen, retry]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-labelledby="qr-scanner-title" className="w-full max-w-xl border border-[#DDE5E1] bg-white p-5 shadow-2xl">
        <header className="flex items-center justify-between border-b border-[#E8ECE8] pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center bg-[#EAF2EF] text-[#08777B]"><Camera size={19}/></span>
            <div><h2 id="qr-scanner-title" className="text-sm font-extrabold text-[#193B3C]">ماسح QR بالكاميرا</h2><p className="mt-1 text-[10px] text-[#829495]">وجّه الكاميرا إلى رمز التذكرة</p></div>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق الكاميرا" className="border border-[#DDE5E1] p-2 text-[#718788] hover:bg-[#F6F8F6]"><X size={17}/></button>
        </header>

        <div className="relative mt-5 aspect-video overflow-hidden bg-[#102B2C]">
          <video ref={videoRef} muted playsInline autoPlay className="h-full w-full object-cover"/>
          {cameraReady ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="relative h-[72%] w-[72%] border-2 border-[#D6A943]"><span className="absolute -left-1 -top-1 h-5 w-5 border-l-4 border-t-4 border-[#D6A943]"/><span className="absolute -right-1 -top-1 h-5 w-5 border-r-4 border-t-4 border-[#D6A943]"/><span className="absolute -bottom-1 -left-1 h-5 w-5 border-b-4 border-l-4 border-[#D6A943]"/><span className="absolute -bottom-1 -right-1 h-5 w-5 border-b-4 border-r-4 border-[#D6A943]"/></div></div> : null}
          {starting ? <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#102B2C]/90 text-white"><LoaderCircle size={26} className="animate-spin text-[#D6A943]"/><span className="text-xs">جاري تشغيل الكاميرا...</span></div> : null}
          {error ? <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white p-6 text-center"><CameraOff size={27} className="text-[#A9822B]"/><p className="max-w-sm text-xs leading-6 text-[#718788]">{error}</p><button type="button" onClick={()=>setRetry((value)=>value+1)} className="inline-flex items-center gap-2 bg-[#073F40] px-4 py-2.5 text-xs font-bold text-white"><RefreshCw size={14}/> إعادة المحاولة</button></div> : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[10px] text-[#829495]">
          <span className="flex items-center gap-2"><i className={"h-2 w-2 rounded-full "+(cameraReady?"bg-[#2C9A70]":"bg-[#D6A943]")}/>{cameraReady?"الكاميرا تعمل — وجّهها نحو الرمز":"بانتظار الكاميرا"}</span>
          <span>يتطلب HTTPS أو localhost وإذن الكاميرا</span>
        </div>
      </section>
    </div>
  );
}

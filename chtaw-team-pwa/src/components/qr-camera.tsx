"use client";
import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import styles from "./presence.module.css";

// Lit un QR avec l'appareil photo. La caméra exige HTTPS (ou 127.0.0.1) et l'accord de l'utilisateur.
export function QrCamera({ onRead }: { onRead: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let stopped = false, stream: MediaStream | null = null, frame: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement("canvas");
    const read = () => {
      const source = video.current;
      if (stopped || !source) return;
      if (source.videoWidth) {
        canvas.width = source.videoWidth; canvas.height = source.videoHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(source, 0, 0);
          const found = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          if (found?.data) { onRead(found.data); }
        }
      }
      frame = setTimeout(read, 300);
    };
    void (async () => {
      try {
        const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) { next.getTracks().forEach(track => track.stop()); return; }
        stream = next;
        if (video.current) { video.current.srcObject = next; await video.current.play(); }
        read();
      } catch {
        if (!stopped) setFailure("Caméra indisponible. Autorisez l’appareil photo, ou scannez avec l’appareil photo du téléphone.");
      }
    })();
    return () => { stopped = true; clearTimeout(frame); stream?.getTracks().forEach(track => track.stop()); };
  }, [onRead]);
  if (failure) return <p role="alert">{failure}</p>;
  return <video ref={video} className={styles.camera} muted playsInline aria-label="Appareil photo" />;
}

import { useRef, useState } from "react";

const viewport = 232;

export function AvatarCrop({ source, cancel, save }: { source: string; cancel: () => void; save: (data: string) => void }) {
  const image = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const scale = size.width ? viewport / Math.min(size.width, size.height) * zoom : 1;
  const fit = (x: number, y: number, factor: number) => {
    const limitX = Math.max(0, (size.width * factor - viewport) / 2);
    const limitY = Math.max(0, (size.height * factor - viewport) / 2);
    return { x: Math.min(limitX, Math.max(-limitX, x)), y: Math.min(limitY, Math.max(-limitY, y)) };
  };
  const exportCrop = () => {
    if (!image.current || !size.width) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const side = viewport / scale;
    ctx.drawImage(image.current, (size.width - side) / 2 - center.x / scale, (size.height - side) / 2 - center.y / scale, side, side, 0, 0, 256, 256);
    save(canvas.toDataURL("image/jpeg", 0.9));
  };
  return <>
    <div className="confirm-title">裁剪头像</div>
    <p className="confirm-text">拖动图片移位置，滑杆缩放。</p>
    <div className="avatar-crop" onPointerDown={(event) => {
      if (!size.width || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, y: event.clientY, startX: center.x, startY: center.y };
    }} onPointerMove={(event) => {
      if (!drag.current) return;
      const { x, y, startX, startY } = drag.current;
      setCenter(fit(startX + event.clientX - x, startY + event.clientY - y, scale));
    }} onLostPointerCapture={() => { drag.current = null; }}>
      <img ref={image} src={source} alt="头像裁剪预览" draggable={false}
        onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        onError={() => setFailed(true)}
        style={{ width: size.width * scale, height: size.height * scale, transform: `translate(calc(-50% + ${center.x}px), calc(-50% + ${center.y}px))` }} />
      <span className="avatar-mask" aria-hidden="true" />
    </div>
    {failed && <p role="alert">无法打开这张图片。</p>}
    <div className="avatar-zoom"><span aria-hidden="true">−</span><input aria-label="缩放图片" type="range" min="1" max="3" step="0.01" value={zoom} onChange={(event) => {
      const next = Number(event.target.value);
      setCenter(fit(center.x, center.y, scale * next / zoom));
      setZoom(next);
    }} /><span aria-hidden="true">＋</span></div>
    <p className="avatar-crop-hint">圆圈里就是头像范围。</p>
    <div className="modal-actions">
      <button type="button" className="btn-primary" disabled={!size.width || failed} onClick={exportCrop}>确认</button>
      <button type="button" className="btn-ghost" onClick={cancel}>取消</button>
    </div>
  </>;
}

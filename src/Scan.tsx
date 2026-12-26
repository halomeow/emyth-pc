// 扫手机上的连接码：摄像头取流 → 逐帧丢给 jsQR → 解出 emyth://pair/… 就回填
// 摄像头拿不到（没装、被占用、驱动拒绝）时只报一句，不挡"粘贴连接码"那条路。
import React, { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

type Props = {
  onClose: () => void
  onCode: (code: string) => void
}

export function Scan({ onClose, onCode }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [err, setErr] = useState('')
  const [hint, setHint] = useState('把手机上的二维码对准摄像头')

  useEffect(() => {
    let stream: MediaStream | null = null
    let raf = 0
    let stopped = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    const tick = () => {
      if (stopped) return
      const v = videoRef.current
      if (v && ctx && v.readyState >= 2 && v.videoWidth) {
        const w = Math.min(640, v.videoWidth)
        const h = Math.round((v.videoHeight / v.videoWidth) * w)
        canvas.width = w
        canvas.height = h
        ctx.drawImage(v, 0, 0, w, h)
        const img = ctx.getImageData(0, 0, w, h)
        const found = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' })
        if (found?.data) {
          stopped = true
          onCode(found.data)
          return
        }
      }
      raf = window.requestAnimationFrame(tick)
    }

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false })
        const v = videoRef.current
        if (!v) return
        v.srcObject = stream
        await v.play()
        setHint('对准后不用按，自动认')
        tick()
      } catch (e) {
        setErr(
          `拿不到摄像头：${String((e as Error)?.message ?? e)}\n这台机器没摄像头，或者被其他程序占着——直接粘贴连接码也一样。`,
        )
      }
    })()

    return () => {
      stopped = true
      if (raf) window.cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <div className="scan-mask" onClick={onClose}>
      <div className="scan-card" onClick={(e) => e.stopPropagation()}>
        <div className="scan-head">
          <span className="scan-title">扫一扫</span>
          <button className="ghost" onClick={onClose}>
            关
          </button>
        </div>
        <div className="scan-stage">
          <video ref={videoRef} className="scan-video" muted playsInline />
          {err ? <div className="scan-err">{err}</div> : null}
        </div>
        <div className="scan-foot">{err ? '粘贴连接码仍然可用' : hint}</div>
      </div>
    </div>
  )
}

// Replaces navigator.mediaDevices.getDisplayMedia with a synthetic, SILENT "game":
// an animated canvas plus a zero-volume audio track. Used only by local scripts and tests.
export function syntheticScreen({ label = 'GAME', width = 1920, height = 1080, audio = true } = {}) {
  const fake = async (options = {}) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const g = canvas.getContext('2d')
    let frame = 0
    const draw = () => {
      frame++
      const hue = (frame * 2) % 360
      g.fillStyle = `hsl(${hue} 45% 22%)`
      g.fillRect(0, 0, width, height)
      g.fillStyle = `hsl(${(hue + 180) % 360} 80% 60%)`
      const x = (frame * 9) % (width + 300) - 150
      g.beginPath(); g.arc(x, height * 0.62, height * 0.09, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#fff6dc'
      g.font = `bold ${Math.round(height / 9)}px sans-serif`
      g.fillText(`${label} ▶ ${frame}`, width * 0.06, height * 0.3)
      g.font = `${Math.round(height / 22)}px monospace`
      g.fillText(`${width}x${height} synthetic test screen`, width * 0.06, height * 0.4)
    }
    draw()
    const timer = setInterval(draw, 1000 / 60)
    const frameRate = options?.video?.frameRate?.max ?? options?.video?.frameRate?.ideal ?? 60
    const stream = canvas.captureStream(frameRate)
    const [video] = stream.getVideoTracks()
    video.addEventListener('ended', () => clearInterval(timer))
    const settings = video.getSettings.bind(video)
    // Real screen captures report their size and surface; mirror that so scaling logic is exercised.
    video.getSettings = () => ({ width, height, frameRate, ...settings(), displaySurface: 'monitor' })
    if (audio) {
      const context = new AudioContext()
      const oscillator = context.createOscillator()
      const silence = context.createGain()
      silence.gain.value = 0
      const destination = context.createMediaStreamDestination()
      oscillator.connect(silence).connect(destination)
      oscillator.start()
      stream.addTrack(destination.stream.getAudioTracks()[0])
    }
    window.__syntheticScreens = (window.__syntheticScreens ?? 0) + 1
    return stream
  }
  if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = fake
}

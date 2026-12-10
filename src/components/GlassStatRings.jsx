import { useEffect, useRef, useState } from 'react'
import { GlassCard } from './liquid-glass/glass-card'
import { StatRings } from './CfbUI'

// The team's OVR / OFF / DEF rings on a pane of liquid glass (Liquid Glass UI
// pilot, see src/components/liquid-glass/README.md). The glass bends and
// frosts the header behind it, picks light or dark glass from that colour and
// tags itself data-glass-tone; the rings take the matching ink so they read on
// any team colour.
export default function GlassStatRings({ items, size = 'md' }) {
  const wrap = useRef(null)
  const [tone, setTone] = useState('dark')

  useEffect(() => {
    const host = wrap.current?.querySelector('[data-glass-host]')
    if (!host) return undefined
    const read = () => setTone(host.getAttribute('data-glass-tone') === 'light' ? 'light' : 'dark')
    read()
    const watch = new MutationObserver(read)
    watch.observe(host, { attributes: true, attributeFilter: ['data-glass-tone'] })
    return () => watch.disconnect()
  }, [])

  const ink = tone === 'light' ? '#171717' : '#ffffff'
  return (
    <div ref={wrap}>
      <GlassCard className="rounded-2xl px-2.5 py-2 sm:px-3.5 sm:py-3">
        <StatRings items={items} ringColor={ink} textColor={ink} size={size} />
      </GlassCard>
    </div>
  )
}

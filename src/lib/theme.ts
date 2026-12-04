import { useEffect, useState } from 'react'

export function useDarkMode() {
  const q = '(prefers-color-scheme: dark)'
  const [dark, setDark] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return dark
}

export const chartTheme = (dark: boolean) => ({
  surface: dark ? '#1f1f1f' : '#ffffff',
  text: dark ? '#efefef' : '#191919',
  textSecondary: dark ? '#9c9c9c' : '#666666',
  grid: dark ? '#333333' : '#ececec',
  axis: dark ? '#4a4a4a' : '#d4d4d4',
})

/** Blauwe reeks van licht naar donker (voor heatmaps en jaren). */
export const BLUE_RAMP = ['#cce3fd', '#9dc8f7', '#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96', '#0e3d7e']
